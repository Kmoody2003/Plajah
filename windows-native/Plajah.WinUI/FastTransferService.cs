using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Win32.SafeHandles;

namespace Plajah.WinUI;

/// <summary>
/// Fast file transfers for Plajah Files, straight between disk and the network — file bytes never pass
/// through the page or sit whole in memory.
///
///   • Upload a byte range of a file on disk to a signed URL (one part of a Drive multipart upload). The page
///     runs several parts at once, so big files go up over parallel connections like Google Drive / OneDrive.
///   • Download a URL to disk over parallel ranged connections (segmented download), each segment written
///     in place into a pre-sized file. One slow connection no longer caps the speed.
///   • Live byte progress to the page (FILES_TRANSFER_PROGRESS) and cancel (FILES_TRANSFER_CANCEL).
/// </summary>
internal static class FastTransferService
{
    /// <summary>Set by MainWindow: posts a message to the page from any thread.</summary>
    public static Action<string, object>? Post;

    private const int Buffer = 1 << 20;                 // 1 MiB reads/writes: few syscalls, full pipes
    private const long SegmentBytes = 16L * 1024 * 1024; // download work unit
    private const long ParallelFromBytes = 24L * 1024 * 1024;
    private const int DownloadConnections = 8;

    private static readonly HttpClient Http = new(new SocketsHttpHandler
    {
        // Parallel parts / segments each need their own connection (HTTP/1.1) or stream (HTTP/2).
        MaxConnectionsPerServer = 64,
        EnableMultipleHttp2Connections = true,
        PooledConnectionLifetime = TimeSpan.FromMinutes(10),
        PooledConnectionIdleTimeout = TimeSpan.FromMinutes(2),
        AutomaticDecompression = DecompressionMethods.None,
        AllowAutoRedirect = true,
        ConnectTimeout = TimeSpan.FromSeconds(20),
    })
    { Timeout = Timeout.InfiniteTimeSpan };

    private static readonly ConcurrentDictionary<string, CancellationTokenSource> Running = new();

    // ── Progress ─────────────────────────────────────────────────────────────────────────────────────

    /// <summary>Counts bytes for one transfer and posts at most ~6 updates a second.</summary>
    internal sealed class Progress
    {
        private readonly string? _id;
        private long _done;
        private long _lastPost;
        public long Total;

        public Progress(string? id, long total) { _id = id; Total = total; }

        public long Done => Interlocked.Read(ref _done);

        public void Add(long n)
        {
            var d = Interlocked.Add(ref _done, n);
            if (_id == null || Post == null) return;
            var now = Environment.TickCount64;
            var last = Interlocked.Read(ref _lastPost);
            if (now - last < 160 && d < Total) return;
            if (Interlocked.CompareExchange(ref _lastPost, now, last) != last) return;
            Post("FILES_TRANSFER_PROGRESS", new { progressId = _id, done = d, total = Total });
        }

        public void Reset(long n) => Interlocked.Add(ref _done, -n);
    }

    public static CancellationToken Register(string? progressId)
    {
        if (string.IsNullOrEmpty(progressId)) return CancellationToken.None;
        var cts = new CancellationTokenSource();
        Running[progressId] = cts;
        return cts.Token;
    }

    public static void Unregister(string? progressId)
    {
        if (!string.IsNullOrEmpty(progressId) && Running.TryRemove(progressId, out var cts)) cts.Dispose();
    }

    public static object Cancel(string progressId)
    {
        if (Running.TryGetValue(progressId, out var cts)) { try { cts.Cancel(); } catch { } return new { success = true }; }
        return new { success = false, error = "Not running" };
    }

    /// <summary>Copy with a 1 MiB buffer, reporting bytes as they move.</summary>
    public static async Task CopyAsync(Stream from, Stream to, Progress? progress, CancellationToken ct, long limit = long.MaxValue)
    {
        var buf = new byte[Buffer];
        long left = limit;
        while (left > 0)
        {
            var n = await from.ReadAsync(buf.AsMemory(0, (int)Math.Min(buf.Length, left)), ct).ConfigureAwait(false);
            if (n <= 0) break;
            await to.WriteAsync(buf.AsMemory(0, n), ct).ConfigureAwait(false);
            left -= n;
            progress?.Add(n);
        }
    }

    /// <summary>Blocking twin of <see cref="CopyAsync"/> for the FtpWebRequest code paths.</summary>
    public static void Copy(Stream from, Stream to, Progress? progress, CancellationToken ct = default)
    {
        var buf = new byte[Buffer];
        int n;
        while ((n = from.Read(buf, 0, buf.Length)) > 0)
        {
            ct.ThrowIfCancellationRequested();
            to.Write(buf, 0, n);
            progress?.Add(n);
        }
    }

    // ── Upload one byte range of a file ─────────────────────────────────────────────────────────────

    /// <summary>Stream that reads [offset, offset+length) of a file and reports progress as HttpClient pulls it.</summary>
    private sealed class RangeReadStream : Stream
    {
        private readonly FileStream _fs;
        private readonly long _length;
        private readonly Progress? _progress;
        private long _pos;

        public RangeReadStream(string path, long offset, long length, Progress? progress)
        {
            _fs = new FileStream(path, new FileStreamOptions
            {
                Mode = FileMode.Open, Access = FileAccess.Read, Share = FileShare.ReadWrite | FileShare.Delete,
                BufferSize = 0, Options = FileOptions.Asynchronous | FileOptions.SequentialScan,
            });
            _fs.Seek(offset, SeekOrigin.Begin);
            _length = length;
            _progress = progress;
        }

        public override bool CanRead => true;
        public override bool CanSeek => false;
        public override bool CanWrite => false;
        public override long Length => _length;
        public override long Position { get => _pos; set => throw new NotSupportedException(); }

        public override int Read(byte[] buffer, int offset, int count) => ReadAsync(buffer.AsMemory(offset, count)).AsTask().GetAwaiter().GetResult();

        public override async ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken ct = default)
        {
            var want = (int)Math.Min(buffer.Length, _length - _pos);
            if (want <= 0) return 0;
            var n = await _fs.ReadAsync(buffer[..want], ct).ConfigureAwait(false);
            _pos += n;
            _progress?.Add(n);
            return n;
        }

        public override void Flush() { }
        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
        public override void SetLength(long value) => throw new NotSupportedException();
        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
        protected override void Dispose(bool disposing) { if (disposing) _fs.Dispose(); base.Dispose(disposing); }
    }

    public static async Task<object> UploadRangeAsync(
        string localPath, string url, long offset, long length, Dictionary<string, string>? headers, string? progressId)
    {
        var ct = Register(progressId);
        try
        {
            if (!File.Exists(localPath)) return new { success = false, error = "Local file not found" };
            var size = new FileInfo(localPath).Length;
            if (length <= 0 || offset + length > size) length = size - offset;
            var progress = new Progress(progressId, length);
            await using var body = new RangeReadStream(localPath, offset, length, progress);
            using var content = new StreamContent(body, Buffer);
            content.Headers.ContentLength = length;
            if (headers != null)
            {
                foreach (var kv in headers)
                {
                    if (kv.Key.Equals("Content-Type", StringComparison.OrdinalIgnoreCase))
                        content.Headers.ContentType = MediaTypeHeaderValue.Parse(kv.Value);
                    else if (!kv.Key.Equals("Content-Length", StringComparison.OrdinalIgnoreCase))
                        content.Headers.TryAddWithoutValidation(kv.Key, kv.Value);
                }
            }
            using var req = new HttpRequestMessage(HttpMethod.Put, url) { Content = content };
            using var res = await Http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct).ConfigureAwait(false);
            var etag = res.Headers.ETag?.Tag ?? (res.Headers.TryGetValues("ETag", out var ev) ? ev.FirstOrDefault() : null);
            if (!res.IsSuccessStatusCode)
            {
                var text = await res.Content.ReadAsStringAsync(ct).ConfigureAwait(false);
                return new { success = false, status = (int)res.StatusCode, error = $"Storage answered {(int)res.StatusCode}: {Trim(text)}" };
            }
            return new { success = true, status = (int)res.StatusCode, etag, size = length };
        }
        catch (OperationCanceledException) { return new { success = false, cancelled = true, error = "Cancelled" }; }
        catch (Exception ex) { return new { success = false, error = ex.Message }; }
        finally { Unregister(progressId); }
    }

    // ── Segmented download to disk ──────────────────────────────────────────────────────────────────

    public static async Task<object> DownloadAsync(string url, string targetPath, Dictionary<string, string>? headers, string? progressId)
    {
        var ct = Register(progressId);
        var part = targetPath + ".plajahpart";
        try
        {
            var dir = Path.GetDirectoryName(targetPath);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);

            // One small ranged GET tells us the size and whether the server can split the file.
            long size = -1;
            var ranged = false;
            using (var probe = NewRequest(url, headers))
            {
                probe.Headers.Range = new RangeHeaderValue(0, 0);
                using var pr = await Http.SendAsync(probe, HttpCompletionOption.ResponseHeadersRead, ct).ConfigureAwait(false);
                if (pr.StatusCode == HttpStatusCode.PartialContent && pr.Content.Headers.ContentRange?.Length is long len)
                {
                    size = len;
                    ranged = true;
                }
                else if (pr.IsSuccessStatusCode)
                {
                    size = pr.Content.Headers.ContentLength ?? -1;
                }
                else
                {
                    return new { success = false, status = (int)pr.StatusCode, error = $"Download failed ({(int)pr.StatusCode})" };
                }
            }

            var progress = new Progress(progressId, Math.Max(size, 0));
            if (ranged && size >= ParallelFromBytes)
                await DownloadSegmentsAsync(url, headers, part, size, progress, ct).ConfigureAwait(false);
            else
                await DownloadSingleAsync(url, headers, part, progress, ct).ConfigureAwait(false);

            File.Move(part, targetPath, overwrite: true);
            return new { success = true, path = targetPath, size = new FileInfo(targetPath).Length, parallel = ranged && size >= ParallelFromBytes };
        }
        catch (OperationCanceledException)
        {
            TryDelete(part);
            return new { success = false, cancelled = true, error = "Cancelled" };
        }
        catch (Exception ex)
        {
            TryDelete(part);
            return new { success = false, error = ex.Message };
        }
        finally { Unregister(progressId); }
    }

    private static HttpRequestMessage NewRequest(string url, Dictionary<string, string>? headers)
    {
        var req = new HttpRequestMessage(HttpMethod.Get, url);
        if (headers != null) foreach (var kv in headers) req.Headers.TryAddWithoutValidation(kv.Key, kv.Value);
        return req;
    }

    private static async Task DownloadSingleAsync(string url, Dictionary<string, string>? headers, string part, Progress progress, CancellationToken ct)
    {
        using var req = NewRequest(url, headers);
        using var res = await Http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct).ConfigureAwait(false);
        res.EnsureSuccessStatusCode();
        if (progress.Total == 0 && res.Content.Headers.ContentLength is long l) progress.Total = l;
        await using var src = await res.Content.ReadAsStreamAsync(ct).ConfigureAwait(false);
        await using var fs = new FileStream(part, FileMode.Create, FileAccess.Write, FileShare.None, Buffer, FileOptions.Asynchronous | FileOptions.SequentialScan);
        await CopyAsync(src, fs, progress, ct).ConfigureAwait(false);
    }

    private static async Task DownloadSegmentsAsync(
        string url, Dictionary<string, string>? headers, string part, long size, Progress progress, CancellationToken ct)
    {
        using (var pre = new FileStream(part, FileMode.Create, FileAccess.Write, FileShare.ReadWrite)) pre.SetLength(size);
        using SafeFileHandle handle = File.OpenHandle(part, FileMode.Open, FileAccess.Write, FileShare.ReadWrite, FileOptions.Asynchronous);

        var queue = new ConcurrentQueue<(long start, long end)>();
        for (long s = 0; s < size; s += SegmentBytes) queue.Enqueue((s, Math.Min(size, s + SegmentBytes) - 1));
        using var linked = CancellationTokenSource.CreateLinkedTokenSource(ct);

        var workerCount = (int)Math.Min(DownloadConnections, (size + SegmentBytes - 1) / SegmentBytes);
        var active = workerCount;

        // Each worker takes slices off the queue and resumes a slice from where it broke. A server that pushes
        // back on parallel connections (429 / 503) gets fewer of them: that worker hands its slice back and
        // stops, the others carry on, and the last one left keeps going with backoff.
        async Task Worker()
        {
            var buf = new byte[Buffer];
            try
            {
                while (queue.TryDequeue(out var seg))
                {
                    var pos = seg.start;
                    var attempt = 0;
                    while (pos <= seg.end)
                    {
                        try
                        {
                            using var req = NewRequest(url, headers);
                            req.Headers.Range = new RangeHeaderValue(pos, seg.end);
                            using var res = await Http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, linked.Token).ConfigureAwait(false);
                            var code = (int)res.StatusCode;
                            if (code is 429 or 503)
                            {
                                if (Volatile.Read(ref active) > 1)
                                {
                                    queue.Enqueue((pos, seg.end));
                                    return; // fewer connections from here on
                                }
                                if (++attempt > 10) throw new IOException($"The server keeps refusing ({code})");
                                var wait = res.Headers.RetryAfter?.Delta ?? TimeSpan.FromSeconds(Math.Min(30, 2 * attempt));
                                await Task.Delay(wait > TimeSpan.FromSeconds(60) ? TimeSpan.FromSeconds(60) : wait, linked.Token).ConfigureAwait(false);
                                continue;
                            }
                            if (res.StatusCode != HttpStatusCode.PartialContent) throw new IOException($"Range not honoured ({code})");
                            await using var src = await res.Content.ReadAsStreamAsync(linked.Token).ConfigureAwait(false);
                            int n;
                            while (pos <= seg.end && (n = await src.ReadAsync(buf.AsMemory(0, (int)Math.Min(buf.Length, seg.end - pos + 1)), linked.Token).ConfigureAwait(false)) > 0)
                            {
                                await RandomAccess.WriteAsync(handle, buf.AsMemory(0, n), pos, linked.Token).ConfigureAwait(false);
                                pos += n;
                                progress.Add(n);
                            }
                            if (pos <= seg.end) throw new IOException("Connection closed early");
                        }
                        catch (OperationCanceledException) when (linked.IsCancellationRequested) { throw; }
                        catch (Exception) when (++attempt <= 6)
                        {
                            // Keep what arrived; the next try asks only for the rest of this slice.
                            await Task.Delay(400 * attempt, linked.Token).ConfigureAwait(false);
                        }
                    }
                }
            }
            finally
            {
                Interlocked.Decrement(ref active);
            }
        }

        try
        {
            await Task.WhenAll(Enumerable.Range(0, workerCount).Select(_ => Worker())).ConfigureAwait(false);
            // A slice handed back just as the others finished: one more pass picks it up.
            if (!queue.IsEmpty) { active = 1; await Worker().ConfigureAwait(false); }
            if (!queue.IsEmpty) throw new IOException("Download incomplete");
        }
        catch { linked.Cancel(); throw; }
    }

    private static void TryDelete(string p) { try { if (File.Exists(p)) File.Delete(p); } catch { } }

    private static string Trim(string s) => s.Length > 300 ? s[..300] : s;
}
