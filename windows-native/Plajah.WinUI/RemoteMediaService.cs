using System;
using System.Collections.Concurrent;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;

namespace Plajah.WinUI;

/// <summary>
/// Remote preview for Plajah Files: play, view and read files where they live (FTP / FTPES / WebDAV / SMB)
/// without downloading them first.
///
///   GET https://localmedia.plajah/__remote?t=TOKEN&amp;p=/remote/path   → ranged byte proxy (video seeks, images, PDFs, text)
///   GET https://localmedia.plajah/__remote_playable?t=TOKEN&amp;p=…      → JSON status of a live HLS preview for formats
///                                                                       the browser can't decode (MPEG-2 .mpg/.ts/.vob, MXF,
///                                                                       AVI, WMV, MKV/AC-3, WMA…); ffmpeg reads the remote
///                                                                       file as a stream and playback starts on the first segment
///   GET https://localmedia.plajah/__hls?job=KEY&amp;f=index.m3u8          → the live playlist and its segments
///
/// The page registers a location once (CONNECTOR_STREAM_REGISTER) and gets a token, so passwords never travel
/// in URLs. Tokens live only in memory for this run of the app.
/// </summary>
internal static class RemoteMediaService
{
    internal sealed record Session(string Proto, string Host, int Port, string User, string? Secret, bool Passive, string Key);

    internal sealed class Plan
    {
        public int Status;
        public string Reason = "";
        public string Headers = "";
        public byte[]? Body;
    }

    private const string Cors = "Access-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, HEAD, OPTIONS\r\nAccess-Control-Allow-Headers: *\r\nAccess-Control-Expose-Headers: Content-Range, Content-Length, Accept-Ranges";

    // A remote round trip costs far more than a disk seek, so each answer carries a bigger slice than local files do.
    private const long ChunkBytes = 4L * 1024 * 1024;
    private const long WholeFileMaxBytes = 32L * 1024 * 1024;

    private static readonly ConcurrentDictionary<string, Session> Sessions = new();
    private static readonly HttpClient Http = new(new HttpClientHandler { AllowAutoRedirect = true }) { Timeout = TimeSpan.FromSeconds(60) };

    // ── Registration ────────────────────────────────────────────────────────────────────────────────────

    public static object Register(JsonElement location, string? secret)
    {
        string S(string name, string fallback = "") =>
            location.TryGetProperty(name, out var el) && el.ValueKind == JsonValueKind.String ? el.GetString() ?? fallback : fallback;

        var proto = S("protocol", "ftp").ToLowerInvariant();
        if (proto == "ftp-insecure") proto = "ftp";
        var host = S("host").Trim();
        foreach (var pre in new[] { "ftpes://", "ftps://", "ftp://", "sftp://", "webdavs://", "webdav://", "https://", "http://" })
            if (host.StartsWith(pre, StringComparison.OrdinalIgnoreCase)) { host = host[pre.Length..]; break; }
        host = host.TrimStart('\\').TrimEnd('/');
        var port = location.TryGetProperty("port", out var pEl) && pEl.TryGetInt32(out var pv) ? pv : 21;
        var passive = !location.TryGetProperty("passive", out var pasv) || pasv.ValueKind != JsonValueKind.False;
        if (string.IsNullOrWhiteSpace(host)) return new { success = false, error = "Host is required" };

        // FtpWebRequest can't do implicit TLS; the connector already talks explicit TLS on 21 for these sites.
        if (proto == "ftps") { proto = "ftpes"; if (port == 990) port = 21; }

        if (proto == "sftp")
            return new { success = false, error = "SFTP files open from a quick download; streaming needs FTP, FTPES, WebDAV or SMB." };

        var key = Hash($"{proto}|{host}|{port}|{S("user")}");
        var token = Convert.ToHexString(RandomNumberGenerator.GetBytes(16)).ToLowerInvariant();
        Sessions[token] = new Session(proto, host, port, S("user"), secret, passive, key);
        // SMB shares are ordinary UNC paths: the page streams them through the local file route directly.
        return new { success = true, token, smbRoot = proto == "smb" ? $@"\\{host}" : null };
    }

    // ── Ranged byte proxy ───────────────────────────────────────────────────────────────────────────────

    private sealed class OpenRead
    {
        public readonly SemaphoreSlim Lock = new(1, 1);
#pragma warning disable SYSLIB0014
        public FtpWebRequest? Req;
#pragma warning restore SYSLIB0014
        public Stream? Stream;
        public long Pos = -1;
        public DateTime LastUsed = DateTime.UtcNow;

        public void Drop()
        {
            var req = Req; var s = Stream;
            Req = null; Stream = null; Pos = -1;
            // Closing a half-read FTP download blocks until the server finishes sending; abort it off-thread.
            _ = Task.Run(() =>
            {
                try { req?.Abort(); } catch { }
                try { s?.Dispose(); } catch { }
            });
        }
    }

    // Sequential playback asks for the next slice exactly where the last one ended: keep that FTP data
    // connection open and keep reading, instead of a new REST + RETR per slice.
    private static readonly ConcurrentDictionary<string, OpenRead> Readers = new();
    private static readonly ConcurrentDictionary<string, (long Size, DateTime At)> Sizes = new();

    public static async Task<Plan> ServeAsync(Uri reqUri, string? rangeHeader)
    {
        var q = ParseQuery(reqUri.Query);
        if (!q.TryGetValue("t", out var token) || !Sessions.TryGetValue(token, out var sess))
            return Error(410, "Gone", "This preview link expired. Open the folder again.");
        var path = q.TryGetValue("p", out var p) ? "/" + p.TrimStart('/') : "/";
        var name = path.Split('/').LastOrDefault() ?? "file";
        var mime = WindowsFileExplorerService.GetMimeType(Path.GetExtension(name));

        try
        {
            if (sess.Proto is "webdav" or "webdavs") return await ServeWebDavAsync(sess, path, mime, rangeHeader).ConfigureAwait(false);
            if (sess.Proto is "ftp" or "ftpes") return await Task.Run(() => ServeFtp(sess, path, mime, rangeHeader)).ConfigureAwait(false);
            return Error(400, "Bad Request", $"{sess.Proto.ToUpperInvariant()} can't stream here.");
        }
        catch (WebException wex) when (wex.Response is FtpWebResponse fr)
        {
            return Error(502, "Bad Gateway", fr.StatusDescription?.Trim() ?? "FTP error");
        }
        catch (Exception ex)
        {
            return Error(502, "Bad Gateway", ex.Message);
        }
    }

    private static (long start, long end, bool ranged) ResolveRange(string? rangeHeader, long size)
    {
        long start = 0, end = size - 1;
        var ranged = false;
        if (!string.IsNullOrEmpty(rangeHeader) && rangeHeader.StartsWith("bytes=") && size > 0)
        {
            ranged = true;
            var spec = rangeHeader["bytes=".Length..].Split(',')[0].Trim();
            var parts = spec.Split('-', 2);
            if (parts[0].Length == 0)
            {
                if (parts.Length > 1 && long.TryParse(parts[1], out var suffix) && suffix > 0) start = Math.Max(0, size - suffix);
            }
            else
            {
                if (long.TryParse(parts[0], out var s)) start = s;
                if (parts.Length > 1 && long.TryParse(parts[1], out var e)) end = Math.Min(e, size - 1);
            }
        }
        return (start, end, ranged);
    }

#pragma warning disable SYSLIB0014 // FtpWebRequest: same zero-dependency client the connector uses
    private static FtpWebRequest NewFtp(Session s, string path, string method)
    {
        var uri = new UriBuilder("ftp", s.Host, s.Port, path).Uri;
        var req = (FtpWebRequest)WebRequest.Create(uri);
        req.Method = method;
        req.EnableSsl = s.Proto == "ftpes";
        req.UsePassive = s.Passive;
        req.UseBinary = true;
        req.KeepAlive = true;
        req.Timeout = 30_000;
        req.ReadWriteTimeout = 60_000;
        req.Credentials = new NetworkCredential(string.IsNullOrEmpty(s.User) ? "anonymous" : s.User, s.Secret ?? string.Empty);
        return req;
    }

    private static long FtpSize(Session s, string path)
    {
        var key = s.Key + "|" + path;
        if (Sizes.TryGetValue(key, out var hit) && DateTime.UtcNow - hit.At < TimeSpan.FromMinutes(2)) return hit.Size;
        var req = NewFtp(s, path, WebRequestMethods.Ftp.GetFileSize);
        using var res = (FtpWebResponse)req.GetResponse();
        var size = res.ContentLength;
        Sizes[key] = (size, DateTime.UtcNow);
        return size;
    }

    private static Plan ServeFtp(Session s, string path, string mime, string? rangeHeader)
    {
        SweepReaders();
        var size = FtpSize(s, path);
        if (size <= 0) return Error(404, "Not Found", "Empty or missing file");

        var (start, end, ranged) = ResolveRange(rangeHeader, size);
        if (start >= size || end < start)
            return new Plan { Status = 416, Reason = "Range Not Satisfiable", Headers = $"Content-Range: bytes */{size}\r\n{Cors}" };

        // Small files (photos, docs) go out whole; media goes out one slice at a time.
        if (!ranged && size > WholeFileMaxBytes) ranged = true;
        if (ranged) end = Math.Min(end, start + ChunkBytes - 1);
        var length = end - start + 1;

        var reader = Readers.GetOrAdd(s.Key + "|" + path, _ => new OpenRead());
        reader.Lock.Wait();
        try
        {
            reader.LastUsed = DateTime.UtcNow;
            if (reader.Stream == null || reader.Pos != start)
            {
                reader.Drop();
                var req = NewFtp(s, path, WebRequestMethods.Ftp.DownloadFile);
                req.ContentOffset = start;
                var res = (FtpWebResponse)req.GetResponse();
                reader.Req = req;
                reader.Stream = res.GetResponseStream();
                reader.Pos = start;
            }
            var buf = new byte[length];
            var got = 0;
            while (got < length)
            {
                var n = reader.Stream!.Read(buf, got, (int)(length - got));
                if (n <= 0) break;
                got += n;
            }
            reader.Pos += got;
            if (got < length || reader.Pos >= size) reader.Drop();
            if (got < length) { Array.Resize(ref buf, got); end = start + got - 1; }

            return ranged
                ? new Plan
                {
                    Status = 206, Reason = "Partial Content", Body = buf,
                    Headers = $"Content-Type: {mime}\r\nContent-Range: bytes {start}-{end}/{size}\r\nContent-Length: {buf.Length}\r\nAccept-Ranges: bytes\r\n{Cors}\r\nCache-Control: private, max-age=600",
                }
                : new Plan
                {
                    Status = 200, Reason = "OK", Body = buf,
                    Headers = $"Content-Type: {mime}\r\nContent-Length: {buf.Length}\r\nAccept-Ranges: bytes\r\n{Cors}\r\nCache-Control: private, max-age=600",
                };
        }
        catch
        {
            reader.Drop();
            throw;
        }
        finally
        {
            reader.Lock.Release();
        }
    }

    private static Stream OpenFtpStream(Session s, string path, out FtpWebRequest req)
    {
        req = NewFtp(s, path, WebRequestMethods.Ftp.DownloadFile);
        req.ReadWriteTimeout = 5 * 60_000;
        var res = (FtpWebResponse)req.GetResponse();
        return res.GetResponseStream();
    }
#pragma warning restore SYSLIB0014

    private static void SweepReaders()
    {
        foreach (var kv in Readers)
        {
            if (DateTime.UtcNow - kv.Value.LastUsed > TimeSpan.FromSeconds(30) && kv.Value.Lock.Wait(0))
            {
                try { kv.Value.Drop(); Readers.TryRemove(kv.Key, out _); }
                finally { kv.Value.Lock.Release(); }
            }
        }
    }

    private static string DavUrl(Session s, string path)
    {
        var https = s.Proto == "webdavs";
        var defPort = https ? 443 : 80;
        var baseUrl = s.Port == defPort || s.Port == 21 ? $"{(https ? "https" : "http")}://{s.Host}" : $"{(https ? "https" : "http")}://{s.Host}:{s.Port}";
        return baseUrl + string.Join('/', path.Split('/').Select(Uri.EscapeDataString));
    }

    private static HttpRequestMessage DavRequest(Session s, string path)
    {
        var req = new HttpRequestMessage(HttpMethod.Get, DavUrl(s, path));
        if (!string.IsNullOrEmpty(s.User) || !string.IsNullOrEmpty(s.Secret))
            req.Headers.Authorization = new AuthenticationHeaderValue("Basic", Convert.ToBase64String(Encoding.UTF8.GetBytes($"{s.User}:{s.Secret ?? ""}")));
        return req;
    }

    private static async Task<Plan> ServeWebDavAsync(Session s, string path, string mime, string? rangeHeader)
    {
        using var req = DavRequest(s, path);
        // Always ask for a bounded slice so a big video never comes through in one piece.
        long start = 0;
        long? end = null;
        var suffixRange = false;
        if (!string.IsNullOrEmpty(rangeHeader) && rangeHeader.StartsWith("bytes="))
        {
            var parts = rangeHeader["bytes=".Length..].Split(',')[0].Split('-', 2);
            if (parts[0].Length > 0 && long.TryParse(parts[0], out var st)) start = st;
            if (parts.Length > 1 && long.TryParse(parts[1], out var en)) end = en;
            suffixRange = parts[0].Length == 0;
        }
        if (suffixRange) req.Headers.TryAddWithoutValidation("Range", rangeHeader);
        else req.Headers.Range = new RangeHeaderValue(start, Math.Min(end ?? long.MaxValue, start + ChunkBytes - 1));
        using var res = await Http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead).ConfigureAwait(false);
        if (!res.IsSuccessStatusCode) return Error((int)res.StatusCode, res.ReasonPhrase ?? "Error", $"WebDAV HTTP {(int)res.StatusCode}");
        var body = await res.Content.ReadAsByteArrayAsync().ConfigureAwait(false);
        var type = res.Content.Headers.ContentType?.MediaType;
        if (string.IsNullOrEmpty(type) || type == "application/octet-stream") type = mime;
        var sb = new StringBuilder();
        sb.Append($"Content-Type: {type}\r\nContent-Length: {body.Length}\r\nAccept-Ranges: bytes\r\n{Cors}\r\nCache-Control: private, max-age=600");
        var cr = res.Content.Headers.ContentRange;
        var partial = res.StatusCode == HttpStatusCode.PartialContent;
        // The page asked for the whole file and the slice we asked for happens to be all of it: answer 200.
        if (partial && string.IsNullOrEmpty(rangeHeader) && cr is { From: 0 } && cr.Length.HasValue && body.Length >= cr.Length.Value)
            partial = false;
        else if (cr != null && cr.From.HasValue) sb.Append($"\r\nContent-Range: bytes {cr.From}-{cr.To}/{(cr.Length?.ToString() ?? "*")}");
        return new Plan { Status = partial ? 206 : 200, Reason = partial ? "Partial Content" : "OK", Body = body, Headers = sb.ToString() };
    }

    // ── Live HLS preview for formats the browser can't decode ──────────────────────────────────────────

    private sealed class HlsJob
    {
        public volatile string State = "working";
        public string? Error;
        public string Dir = "";
        public Process? Ffmpeg;
        public Action? AbortSource;
        public DateTime LastTouched = DateTime.UtcNow;
        public volatile bool Finished;
    }

    private static readonly ConcurrentDictionary<string, HlsJob> Jobs = new();
    private static int _watchdog;

    private static readonly string[] AudioExts =
        { ".wma", ".aif", ".aiff", ".aifc", ".ape", ".ac3", ".eac3", ".dts", ".wv", ".tta", ".mka", ".amr", ".au", ".ra", ".mpc", ".mp2", ".m2a" };

    private static string HlsRoot => Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Plajah", "remote-preview");

    public static string PlayableStatus(Uri reqUri)
    {
        try
        {
            var q = ParseQuery(reqUri.Query);
            if (!q.TryGetValue("t", out var token) || !Sessions.TryGetValue(token, out var sess))
                return Json(new { state = "failed", error = "This preview link expired. Open the folder again." });
            var path = q.TryGetValue("p", out var p) ? "/" + p.TrimStart('/') : "/";
            var ffmpeg = FfmpegLocator.Any.Path;
            if (ffmpeg == null)
                return Json(new { state = "failed", error = "ffmpeg isn't installed, so this format can't be previewed.", needsFfmpeg = true });

            StartWatchdog();
            var key = Hash(sess.Key + "|" + path);
            var job = Jobs.GetOrAdd(key, k =>
            {
                var j = new HlsJob { Dir = Path.Combine(HlsRoot, k) };
                _ = Task.Run(() => RunHlsAsync(ffmpeg, sess, path, k, j));
                return j;
            });
            job.LastTouched = DateTime.UtcNow;

            if (job.State == "failed")
            {
                Jobs.TryRemove(key, out _);
                return Json(new { state = "failed", error = job.Error ?? "Preview failed" });
            }
            var playlist = Path.Combine(job.Dir, "index.m3u8");
            if (File.Exists(playlist) && ReadShared(playlist).Contains(".ts"))
            {
                return Json(new
                {
                    state = "ready",
                    progress = 1,
                    url = $"https://localmedia.plajah/__hls?job={key}&f=index.m3u8",
                    live = !job.Finished,
                    mode = "stream",
                });
            }
            return Json(new { state = "working", progress = 0, mode = "stream" });
        }
        catch (Exception ex)
        {
            return Json(new { state = "failed", error = ex.Message });
        }
    }

    public static Plan ServeHls(Uri reqUri)
    {
        var q = ParseQuery(reqUri.Query);
        if (!q.TryGetValue("job", out var key) || !Jobs.TryGetValue(key, out var job))
            return Error(404, "Not Found", "Preview ended");
        job.LastTouched = DateTime.UtcNow;
        var f = q.TryGetValue("f", out var fv) ? Path.GetFileName(fv) : "index.m3u8";
        var file = Path.Combine(job.Dir, f);
        if (!File.Exists(file)) return Error(404, "Not Found", "Segment not ready");
        var bytes = f.EndsWith(".m3u8") ? Encoding.UTF8.GetBytes(ReadShared(file)) : File.ReadAllBytes(file);
        var type = f.EndsWith(".m3u8") ? "application/vnd.apple.mpegurl" : "video/mp2t";
        // The playlist grows while ffmpeg works: never cache it. Segments never change once written.
        var cache = f.EndsWith(".m3u8") ? "no-store" : "private, max-age=3600";
        return new Plan { Status = 200, Reason = "OK", Body = bytes, Headers = $"Content-Type: {type}\r\nContent-Length: {bytes.Length}\r\n{Cors}\r\nCache-Control: {cache}" };
    }

    private static async Task RunHlsAsync(string ffmpeg, Session s, string path, string key, HlsJob job)
    {
        try
        {
            if (Directory.Exists(job.Dir)) { try { Directory.Delete(job.Dir, true); } catch { } }
            Directory.CreateDirectory(job.Dir);

            var ext = Path.GetExtension(path).ToLowerInvariant();
            var audioOnly = AudioExts.Contains(ext);
            var have = FfmpegLocator.Any.Encoders;
            var encoders = audioOnly ? new[] { "" }
                : new[] { "h264_nvenc", "h264_qsv", "h264_amf", "libx264" }.Where(have.Contains).DefaultIfEmpty("libx264").ToArray();

            string? lastErr = null;
            foreach (var enc in encoders)
            {
                if (DateTime.UtcNow - job.LastTouched > TimeSpan.FromSeconds(60)) break; // nobody is watching any more
                var (ok, err, producedSegments) = await RunOneEncoderAsync(ffmpeg, s, path, key, job, enc, audioOnly).ConfigureAwait(false);
                if (ok || producedSegments)
                {
                    job.Finished = true;
                    return;
                }
                lastErr = err;
            }
            job.Error = string.IsNullOrWhiteSpace(lastErr) ? "ffmpeg could not preview this file" : lastErr;
            job.State = "failed";
        }
        catch (Exception ex)
        {
            job.Error = ex.Message;
            job.State = "failed";
            CrashLog.Write("RemotePreview", ex);
        }
    }

    private static async Task<(bool ok, string? err, bool producedSegments)> RunOneEncoderAsync(
        string ffmpeg, Session s, string path, string key, HlsJob job, string enc, bool audioOnly)
    {
        foreach (var f in Directory.GetFiles(job.Dir)) { try { File.Delete(f); } catch { } }

        // SMB: ffmpeg reads the share directly (it can seek). FTP / WebDAV: we stream the bytes into stdin,
        // so it works the same with TLS, odd ports and any login.
        var smb = s.Proto == "smb";
        var input = smb ? $"\"\\\\{s.Host}\\{path.TrimStart('/').Replace('/', '\\')}\"" : "pipe:0";

        // Preview, not master: cap at 1080p, deinterlace broadcast MPEG-2, keyframe every 2 s so segments are short.
        var videoArgs = audioOnly ? "-vn"
            : enc == "libx264"
                ? "-map 0:v:0 -vf \"yadif=deint=interlaced,scale='min(1920,iw)':-2\" -c:v libx264 -preset veryfast -crf 22 -pix_fmt yuv420p -force_key_frames \"expr:gte(t,n_forced*2)\""
                : $"-map 0:v:0 -vf \"yadif=deint=interlaced,scale='min(1920,iw)':-2\" -c:v {enc} -b:v 8M -pix_fmt yuv420p -g 60 -force_key_frames \"expr:gte(t,n_forced*2)\"";
        var baseUrl = $"https://localmedia.plajah/__hls?job={key}&f=";
        var args = $"-hide_banner -y -fflags +genpts+discardcorrupt -analyzeduration 20M -probesize 20M -i {input} " +
                   $"{videoArgs} -map 0:a:0? -c:a aac -b:a 192k -ac 2 -sn -dn " +
                   $"-f hls -hls_time 2 -hls_list_size 0 -hls_playlist_type event -hls_flags independent_segments+temp_file " +
                   $"-hls_segment_filename \"{Path.Combine(job.Dir, "seg_%05d.ts")}\" -hls_base_url \"{baseUrl}\" " +
                   $"\"{Path.Combine(job.Dir, "index.m3u8")}\"";

        var psi = new ProcessStartInfo(ffmpeg, args)
        {
            RedirectStandardInput = !smb, RedirectStandardOutput = true, RedirectStandardError = true,
            UseShellExecute = false, CreateNoWindow = true,
        };
        using var proc = Process.Start(psi);
        if (proc == null) return (false, "ffmpeg did not start", false);
        job.Ffmpeg = proc;
        try { proc.PriorityClass = ProcessPriorityClass.BelowNormal; } catch { }

        var errTail = new StringBuilder();
        var errTask = Task.Run(async () =>
        {
            string? line;
            while ((line = await proc.StandardError.ReadLineAsync().ConfigureAwait(false)) != null)
            {
                lock (errTail)
                {
                    errTail.AppendLine(line);
                    if (errTail.Length > 4000) errTail.Remove(0, errTail.Length - 2000);
                }
            }
        });
        _ = proc.StandardOutput.ReadToEndAsync();

        Task feed = Task.CompletedTask;
        if (!smb)
        {
            feed = Task.Run(async () =>
            {
                Stream? src = null;
                try
                {
                    if (s.Proto is "ftp" or "ftpes")
                    {
#pragma warning disable SYSLIB0014
                        src = OpenFtpStream(s, path, out var req);
                        job.AbortSource = () => { try { req.Abort(); } catch { } };
#pragma warning restore SYSLIB0014
                    }
                    else
                    {
                        var hreq = DavRequest(s, path);
                        var cts = new CancellationTokenSource();
                        job.AbortSource = () => { try { cts.Cancel(); } catch { } };
                        var hres = await Http.SendAsync(hreq, HttpCompletionOption.ResponseHeadersRead, cts.Token).ConfigureAwait(false);
                        hres.EnsureSuccessStatusCode();
                        src = await hres.Content.ReadAsStreamAsync(cts.Token).ConfigureAwait(false);
                    }
                    var sink = proc.StandardInput.BaseStream;
                    var buf = new byte[1 << 17];
                    int n;
                    while ((n = await src.ReadAsync(buf).ConfigureAwait(false)) > 0)
                        await sink.WriteAsync(buf.AsMemory(0, n)).ConfigureAwait(false);
                }
                catch { /* ffmpeg exited or the preview was closed */ }
                finally
                {
                    try { proc.StandardInput.Close(); } catch { }
                    job.AbortSource?.Invoke();
                    try { src?.Dispose(); } catch { }
                }
            });
        }

        await proc.WaitForExitAsync().ConfigureAwait(false);
        await feed.ConfigureAwait(false);
        await errTask.ConfigureAwait(false);
        job.Ffmpeg = null;

        var produced = Directory.GetFiles(job.Dir, "seg_*.ts").Length > 0;
        if (proc.ExitCode == 0) return (true, null, produced);
        string? last;
        lock (errTail) last = errTail.ToString().Split('\n', StringSplitOptions.RemoveEmptyEntries).LastOrDefault()?.Trim();
        return (false, last, produced);
    }

    /// <summary>Stop a preview nobody watches (closed the stage, moved on) so it doesn't pull the whole file.</summary>
    private static void StartWatchdog()
    {
        if (Interlocked.Exchange(ref _watchdog, 1) == 1) return;
        _ = Task.Run(async () =>
        {
            while (true)
            {
                await Task.Delay(10_000).ConfigureAwait(false);
                foreach (var kv in Jobs)
                {
                    var j = kv.Value;
                    var idle = DateTime.UtcNow - j.LastTouched;
                    if (!j.Finished && idle > TimeSpan.FromSeconds(45))
                    {
                        try { j.AbortSource?.Invoke(); } catch { }
                        try { if (j.Ffmpeg is { HasExited: false } p) p.Kill(true); } catch { }
                        Jobs.TryRemove(kv.Key, out _);
                        TryDeleteLater(j.Dir);
                    }
                    else if (j.Finished && idle > TimeSpan.FromMinutes(30))
                    {
                        Jobs.TryRemove(kv.Key, out _);
                        TryDeleteLater(j.Dir);
                    }
                }
            }
        });
    }

    private static void TryDeleteLater(string dir) => _ = Task.Run(async () =>
    {
        await Task.Delay(3000).ConfigureAwait(false);
        try { if (Directory.Exists(dir)) Directory.Delete(dir, true); } catch { }
    });

    // ── helpers ─────────────────────────────────────────────────────────────────────────────────────────

    private static string ReadShared(string file)
    {
        using var fs = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
        using var sr = new StreamReader(fs);
        return sr.ReadToEnd();
    }

    private static System.Collections.Generic.Dictionary<string, string> ParseQuery(string query)
    {
        var d = new System.Collections.Generic.Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var part in query.TrimStart('?').Split('&', StringSplitOptions.RemoveEmptyEntries))
        {
            var kv = part.Split('=', 2);
            d[kv[0]] = kv.Length > 1 ? Uri.UnescapeDataString(kv[1].Replace('+', ' ')) : "";
        }
        return d;
    }

    private static Plan Error(int status, string reason, string message)
    {
        var body = Encoding.UTF8.GetBytes(message);
        return new Plan { Status = status, Reason = reason, Body = body, Headers = $"Content-Type: text/plain; charset=utf-8\r\nContent-Length: {body.Length}\r\n{Cors}" };
    }

    private static string Hash(string s) => Convert.ToHexString(SHA1.HashData(Encoding.UTF8.GetBytes(s)))[..20].ToLowerInvariant();

    private static string Json(object o) => JsonSerializer.Serialize(o);
}
