using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Net.Security;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Xml.Linq;
using Windows.Security.Credentials;

namespace Plajah.WinUI;

/// <summary>
/// Connected Storage Bridge: FileZilla profile auto-import, Windows Credential Manager (PasswordVault),
/// SMB/UNC LAN shares, WebDAV (HTTP/HTTPS), FTP/FTPS/FTPES, and Windows OpenSSH SFTP batch ops.
/// Credentials stay native in PasswordVault and are never written to browser localStorage.
/// </summary>
internal sealed class WindowsStorageConnectorService
{
    private const string VaultResourcePrefix = "PlajahConnector:";

    /// <summary>Byte progress for the transfer this op belongs to (flows into Task.Run with the op).</summary>
    private static readonly System.Threading.AsyncLocal<FastTransferService.Progress?> CurrentProgress = new();
    /// <summary>FTP resume: bytes the receiving side already holds (download: the local file; upload: the server file).</summary>
    private static readonly System.Threading.AsyncLocal<long> CurrentOffset = new();
    private static readonly HttpClient DavClient = new() { Timeout = TimeSpan.FromSeconds(45) };
    /// <summary>
    /// WebDAV file transfers: no overall time limit (a big upload takes far longer than 45 s, and the old cap
    /// cut every one of them off). A dead host still fails fast on connect.
    /// </summary>
    private static readonly HttpClient DavTransferClient = new(new SocketsHttpHandler
    {
        ConnectTimeout = TimeSpan.FromSeconds(30),
        PooledConnectionIdleTimeout = TimeSpan.FromMinutes(2),
    })
    { Timeout = System.Threading.Timeout.InfiniteTimeSpan };

    public object ReadDefaultFileZillaXml()
    {
        try
        {
            var appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
            var fzDir = Path.Combine(appData, "FileZilla");
            var siteMgr = Path.Combine(fzDir, "sitemanager.xml");
            var recent = Path.Combine(fzDir, "recentservers.xml");
            var siteXml = File.Exists(siteMgr) ? File.ReadAllText(siteMgr, Encoding.UTF8) : null;
            var recentXml = File.Exists(recent) ? File.ReadAllText(recent, Encoding.UTF8) : null;
            var paths = new List<string>();
            if (siteXml != null) paths.Add(siteMgr);
            if (recentXml != null) paths.Add(recent);
            return new
            {
                found = siteXml != null || recentXml != null,
                siteManagerXml = siteXml,
                recentServersXml = recentXml,
                paths,
            };
        }
        catch
        {
            return new { found = false };
        }
    }

    public void SaveSecret(string id, string user, string secret)
    {
        if (string.IsNullOrWhiteSpace(id) || string.IsNullOrEmpty(secret)) return;
        DeleteSecret(id);
        var vault = new PasswordVault();
        vault.Add(new PasswordCredential($"{VaultResourcePrefix}{id}", string.IsNullOrWhiteSpace(user) ? "anonymous" : user, secret));
    }

    public string? GetSecret(string id)
    {
        if (string.IsNullOrWhiteSpace(id)) return null;
        try
        {
            var vault = new PasswordVault();
            var list = vault.FindAllByResource($"{VaultResourcePrefix}{id}");
            var first = list.FirstOrDefault();
            if (first == null) return null;
            first.RetrievePassword();
            return first.Password;
        }
        catch
        {
            return null;
        }
    }

    public void DeleteSecret(string id)
    {
        if (string.IsNullOrWhiteSpace(id)) return;
        try
        {
            var vault = new PasswordVault();
            foreach (var c in vault.FindAllByResource($"{VaultResourcePrefix}{id}").ToList())
            {
                vault.Remove(c);
            }
        }
        catch { /* none found */ }
    }

    private static string SanitizeHost(string raw)
    {
        var h = (raw ?? string.Empty).Trim();
        string[] prefixes = { "ftpes://", "ftps://", "ftp://", "sftp://", "webdavs://", "webdav://", "https://", "http://" };
        foreach (var p in prefixes)
        {
            if (h.StartsWith(p, StringComparison.OrdinalIgnoreCase))
            {
                h = h[p.Length..];
                break;
            }
        }
        return h.TrimStart('\\').TrimEnd('/');
    }

    public async Task<object> InvokeOpAsync(
        JsonElement location,
        string op,
        string remotePath,
        string? newName,
        string? localPath,
        string? secretOverride,
        string? progressId = null,
        long offset = 0)
    {
        CurrentOffset.Value = offset > 0 && op is "download_to_local" or "upload_from_local" ? offset : 0;
        CurrentProgress.Value = progressId != null && op is "download_to_local" or "upload_from_local"
            ? new FastTransferService.Progress(progressId, 0)
            : null;
        if (CurrentProgress.Value != null && op == "upload_from_local" && File.Exists(localPath))
            CurrentProgress.Value.Total = new FileInfo(localPath!).Length;
        var id = location.TryGetProperty("id", out var idEl) ? idEl.GetString() ?? "" : "";
        var proto = (location.TryGetProperty("protocol", out var pEl) ? pEl.GetString() : "ftp")?.ToLowerInvariant() ?? "ftp";
        if (proto == "ftp-insecure") proto = "ftp";
        var host = SanitizeHost(location.TryGetProperty("host", out var hEl) ? hEl.GetString() ?? "" : "");
        var port = location.TryGetProperty("port", out var ptEl) && ptEl.TryGetInt32(out var pv) ? pv : 21;
        var user = location.TryGetProperty("user", out var uEl) ? uEl.GetString() ?? "" : "";
        var account = location.TryGetProperty("account", out var aEl) ? aEl.GetString() ?? "" : "";
        var passive = !location.TryGetProperty("passive", out var pasvEl) || pasvEl.ValueKind != JsonValueKind.False;
        var secret = !string.IsNullOrEmpty(secretOverride) ? secretOverride : GetSecret(id);

        if (string.IsNullOrWhiteSpace(host)) return new { success = false, error = "Host is required" };

        // Opening/playing a remote file: with no target given, fetch it into a per-location cache
        // so Files can preview it through localmedia.plajah like any local file.
        if (op == "download_to_local" && string.IsNullOrWhiteSpace(localPath))
        {
            var fileName = Path.GetFileName((remotePath ?? "").Replace('\\', '/').TrimEnd('/'));
            if (string.IsNullOrWhiteSpace(fileName)) return new { success = false, error = "Pick a file to open" };
            foreach (var c in Path.GetInvalidFileNameChars()) fileName = fileName.Replace(c, '_');
            var safeId = new string((string.IsNullOrEmpty(id) ? host : id).Select(ch => char.IsLetterOrDigit(ch) || ch is '-' or '_' ? ch : '_').ToArray());
            var remoteDirHash = Convert.ToHexString(System.Security.Cryptography.SHA1.HashData(Encoding.UTF8.GetBytes(remotePath ?? "")))[..10];
            localPath = Path.Combine(Path.GetTempPath(), "PlajahRemoteCache", safeId, remoteDirHash, fileName);
        }

        // Implicit FTPS (TLS from the first byte, usually port 990) is not something FtpWebRequest can do.
        // Most servers that offer it also take explicit TLS on 21, so try that instead.
        var implicitFtps = proto == "ftps";
        if (implicitFtps)
        {
            proto = "ftpes";
            if (port == 990) port = 21;
        }

        try
        {
            return proto switch
            {
                "smb" => await HandleSmbAsync(host, remotePath, op, newName, localPath),
                "webdav" or "webdavs" => await HandleWebDavAsync(proto == "webdavs", host, port, user, secret, remotePath, op, newName, localPath),
                "ftp" or "ftpes" => await HandleFtpAsync(proto != "ftp", proto == "ftp", passive, host, port, user, account, secret, remotePath, op, newName, localPath),
                "sftp" => await HandleSftpAsync(host, port, user, remotePath, op, newName, localPath),
                _ => new { success = false, error = $"Protocol '{proto}' is not supported natively yet." },
            };
        }
        catch (Exception ex) when (implicitFtps)
        {
            return new
            {
                success = false,
                error = $"This site is set to implicit FTPS (port 990), which Plajah connects to as explicit TLS on port {port}, and that failed ({ex.Message}). Ask the host whether FTPES on port 21 is enabled, or switch the location to SFTP.",
            };
        }
        catch (WebException wex) when (wex.Response is FtpWebResponse ftpResp && !string.IsNullOrWhiteSpace(ftpResp.StatusDescription))
        {
            return new { success = false, error = ftpResp.StatusDescription.Trim() };
        }
        catch (WebException wex) when (wex.Status == WebExceptionStatus.Timeout)
        {
            return new { success = false, error = $"{host} did not answer in time. Check the host and port, or try switching passive mode in the location settings." };
        }
        catch (Exception ex)
        {
            return new { success = false, error = ex.Message };
        }
    }

    private static Task<object> HandleSmbAsync(string host, string remotePath, string op, string? newName, string? localPath)
    {
        return Task.Run<object>(() =>
        {
            var rel = (remotePath ?? string.Empty).Replace('/', '\\').TrimStart('\\');
            var unc = string.IsNullOrEmpty(rel) ? $@"\\{host}" : $@"\\{host}\{rel}";
            if (op == "list")
            {
                if (!Directory.Exists(unc)) return new { success = false, error = $"SMB path unreachable: {unc}" };
                var di = new DirectoryInfo(unc);
                var entries = di.EnumerateFileSystemInfos("*", new EnumerationOptions { IgnoreInaccessible = true })
                    .Take(1500)
                    .Select(fsi => new
                    {
                        name = fsi.Name,
                        fullPath = "/" + Path.GetRelativePath($@"\\{host}", fsi.FullName).Replace('\\', '/'),
                        isDirectory = fsi is DirectoryInfo,
                        size = fsi is FileInfo fi ? fi.Length : 0L,
                        lastModified = new DateTimeOffset(fsi.LastWriteTimeUtc).ToUnixTimeMilliseconds(),
                        extension = fsi is DirectoryInfo ? "" : fsi.Extension,
                    })
                    .ToList();
                return new { success = true, entries };
            }
            if (op == "mkdir")
            {
                Directory.CreateDirectory(unc);
                return new { success = true };
            }
            if (op == "rename" && !string.IsNullOrWhiteSpace(newName))
            {
                // A newName starting with "/" is a full path on the same share: a move, not just a rename.
                var dest = newName.StartsWith('/')
                    ? $@"\\{host}\" + newName.TrimStart('/').Replace('/', '\\')
                    : Path.Combine(Path.GetDirectoryName(unc) ?? unc, Path.GetFileName(newName));
                if (Directory.Exists(unc)) Directory.Move(unc, dest);
                else if (File.Exists(unc)) File.Move(unc, dest);
                return new { success = true };
            }
            if (op == "delete")
            {
                if (Directory.Exists(unc)) Directory.Delete(unc, true);
                else if (File.Exists(unc)) File.Delete(unc);
                return new { success = true };
            }
            if (op == "download_to_local" && !string.IsNullOrWhiteSpace(localPath))
            {
                var dir = Path.GetDirectoryName(localPath);
                if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
                var from = CopyFileWithProgress(unc, localPath, CurrentOffset.Value);
                return new { success = true, localPath, resumedFrom = from };
            }
            if (op == "upload_from_local" && !string.IsNullOrWhiteSpace(localPath) && File.Exists(localPath))
            {
                var dir = Path.GetDirectoryName(unc);
                if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
                var from = CopyFileWithProgress(localPath, unc, CurrentOffset.Value);
                return new { success = true, resumedFrom = from };
            }
            return new { success = false, error = $"Unsupported SMB op: {op}" };
        });
    }

    private static void DavAuth(HttpRequestMessage req, string user, string? secret)
    {
        if (!string.IsNullOrEmpty(user) || !string.IsNullOrEmpty(secret))
            req.Headers.Authorization = new AuthenticationHeaderValue("Basic", Convert.ToBase64String(Encoding.UTF8.GetBytes($"{user}:{secret ?? ""}")));
    }

    /// <summary>A WebDAV file's size (HEAD, then PROPFIND), or -1 when the server won't say.</summary>
    private static async Task<long> DavRemoteSizeAsync(string url, string user, string? secret)
    {
        try
        {
            using var head = new HttpRequestMessage(HttpMethod.Head, url);
            DavAuth(head, user, secret);
            using var hr = await DavClient.SendAsync(head);
            if (hr.IsSuccessStatusCode && hr.Content.Headers.ContentLength is long len) return len;
            using var pf = new HttpRequestMessage(new HttpMethod("PROPFIND"), url);
            DavAuth(pf, user, secret);
            pf.Headers.Add("Depth", "0");
            pf.Content = new StringContent("<?xml version=\"1.0\" encoding=\"utf-8\"?><D:propfind xmlns:D=\"DAV:\"><D:prop><D:getcontentlength/></D:prop></D:propfind>", Encoding.UTF8, "application/xml");
            using var pr = await DavClient.SendAsync(pf);
            if (!pr.IsSuccessStatusCode) return -1;
            var v = XDocument.Parse(await pr.Content.ReadAsStringAsync()).Descendants().FirstOrDefault(x => x.Name.LocalName == "getcontentlength")?.Value;
            return long.TryParse(v, NumberStyles.Integer, CultureInfo.InvariantCulture, out var n) ? n : -1;
        }
        catch
        {
            return -1;
        }
    }

    /// <summary>
    /// Add bytes [offset, total) of a local file to the end of the partial file on a WebDAV server.
    /// WebDAV has no single standard for this, so try the two common ones — sabre/dav's PATCH
    /// (X-Update-Range: append) and PUT with Content-Range (Apache mod_dav and others) — and only count it
    /// when the server's size afterwards is exactly the whole file. False = send the whole file instead.
    /// </summary>
    private static async Task<bool> DavTryAppendAsync(string url, string user, string? secret, string localPath, long offset, long total)
    {
        if (await DavRemoteSizeAsync(url, user, secret) != offset) return false;
        foreach (var style in new[] { "sabre", "content-range" })
        {
            await using var fs = new FileStream(localPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite, 1 << 20);
            fs.Seek(offset, SeekOrigin.Begin);
            var progress = CurrentProgress.Value;
            progress?.Reset(progress.Done);
            progress?.Add(offset);
            var content = new StreamContent(new ProgressReadStream(fs, progress), 1 << 20);
            HttpRequestMessage req;
            if (style == "sabre")
            {
                req = new HttpRequestMessage(new HttpMethod("PATCH"), url) { Content = content };
                req.Headers.Add("X-Update-Range", "append");
                content.Headers.ContentType = new MediaTypeHeaderValue("application/x-sabredav-partialupdate");
            }
            else
            {
                req = new HttpRequestMessage(HttpMethod.Put, url) { Content = content };
                content.Headers.ContentRange = new ContentRangeHeaderValue(offset, total - 1, total);
            }
            DavAuth(req, user, secret);
            try
            {
                using var res = await DavTransferClient.SendAsync(req);
                if (res.IsSuccessStatusCode && await DavRemoteSizeAsync(url, user, secret) == total) return true;
            }
            catch
            {
                if (await DavRemoteSizeAsync(url, user, secret) == total) return true;
            }
            finally
            {
                req.Dispose();
            }
            // A server that ignored the range may have replaced the file with just the tail: then there is
            // nothing left to append to, so stop and send it whole.
            if (await DavRemoteSizeAsync(url, user, secret) != offset) return false;
        }
        return false;
    }

    private static async Task<object> HandleWebDavAsync(
        bool https, string host, int port, string user, string? secret, string remotePath, string op, string? newName, string? localPath)
    {
        var scheme = https ? "https" : "http";
        var defaultPort = https ? 443 : 80;
        var baseUrl = port == defaultPort ? $"{scheme}://{host}" : $"{scheme}://{host}:{port}";
        var cleanPath = "/" + (remotePath ?? "/").TrimStart('/');
        var fullUrl = $"{baseUrl}{cleanPath}";

        if (op == "download_to_local" && !string.IsNullOrWhiteSpace(localPath))
        {
            // Resume: the local file already holds the first `offset` bytes — ask for the rest (Range).
            var offset = CurrentOffset.Value;
            var wantRange = offset > 0 && File.Exists(localPath) && new FileInfo(localPath).Length == offset;
            using var dlReq = new HttpRequestMessage(HttpMethod.Get, fullUrl);
            DavAuth(dlReq, user, secret);
            if (wantRange) dlReq.Headers.Range = new RangeHeaderValue(offset, null);
            using var dlRes = await DavTransferClient.SendAsync(dlReq, HttpCompletionOption.ResponseHeadersRead);
            // 416 = nothing left past `offset`: the local copy is already whole.
            if (wantRange && dlRes.StatusCode == HttpStatusCode.RequestedRangeNotSatisfiable)
                return new { success = true, localPath, resumedFrom = offset };
            if (!dlRes.IsSuccessStatusCode) return new { success = false, error = $"WebDAV HTTP {(int)dlRes.StatusCode}" };
            // 206 = the server honoured the range; a plain 200 means it sent the whole file, so start over.
            var resumed = wantRange && dlRes.StatusCode == HttpStatusCode.PartialContent;
            var dir = Path.GetDirectoryName(localPath);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            await using var rs = await dlRes.Content.ReadAsStreamAsync();
            await using var fs = new FileStream(localPath, resumed ? FileMode.Append : FileMode.Create, FileAccess.Write, FileShare.None, 1 << 20);
            if (CurrentProgress.Value is { } dp)
            {
                if (dlRes.Content.Headers.ContentLength is long dl) dp.Total = (resumed ? offset : 0) + dl;
                if (resumed) dp.Add(offset);
            }
            await FastTransferService.CopyAsync(rs, fs, CurrentProgress.Value, default);
            return new { success = true, localPath, resumedFrom = resumed ? offset : 0 };
        }
        if (op == "upload_from_local" && !string.IsNullOrWhiteSpace(localPath) && File.Exists(localPath))
        {
            var total = new FileInfo(localPath).Length;
            var offset = CurrentOffset.Value;
            if (offset > 0 && offset < total)
            {
                var appended = await DavTryAppendAsync(fullUrl, user, secret, localPath, offset, total);
                if (appended) return new { success = true, resumedFrom = offset };
                // The server can't add to a file: send the whole thing over the top.
                CurrentProgress.Value?.Reset(CurrentProgress.Value.Done);
            }
            await using var fs = new FileStream(localPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite, 1 << 20);
            using var upReq = new HttpRequestMessage(HttpMethod.Put, fullUrl) { Content = new StreamContent(new ProgressReadStream(fs, CurrentProgress.Value), 1 << 20) };
            DavAuth(upReq, user, secret);
            try
            {
                using var upRes = await DavTransferClient.SendAsync(upReq);
                return upRes.IsSuccessStatusCode ? new { success = true } : new { success = false, error = $"WebDAV HTTP {(int)upRes.StatusCode}" };
            }
            catch (Exception)
            {
                // Every byte landed but the reply got lost: the file is whole.
                if (await DavRemoteSizeAsync(fullUrl, user, secret) == total) return new { success = true, verifiedBySize = true };
                throw;
            }
        }

        using var req = new HttpRequestMessage(new HttpMethod(op switch
        {
            "list" => "PROPFIND",
            "mkdir" => "MKCOL",
            "delete" => "DELETE",
            "rename" => "MOVE",
            _ => "GET",
        }), fullUrl);

        if (!string.IsNullOrEmpty(user) || !string.IsNullOrEmpty(secret))
        {
            var token = Convert.ToBase64String(Encoding.UTF8.GetBytes($"{user}:{secret ?? ""}"));
            req.Headers.Authorization = new AuthenticationHeaderValue("Basic", token);
        }

        if (op == "list")
        {
            req.Headers.Add("Depth", "1");
            req.Content = new StringContent("<?xml version=\"1.0\" encoding=\"utf-8\"?><D:propfind xmlns:D=\"DAV:\"><D:allprop/></D:propfind>", Encoding.UTF8, "application/xml");
            using var res = await DavClient.SendAsync(req);
            if (!res.IsSuccessStatusCode) return new { success = false, error = $"WebDAV HTTP {(int)res.StatusCode}" };
            var xml = await res.Content.ReadAsStringAsync();
            var doc = XDocument.Parse(xml);
            var entries = new List<object>();
            var reqNorm = cleanPath.TrimEnd('/') is { Length: > 0 } p ? p : "/";

            foreach (var r in doc.Descendants().Where(x => x.Name.LocalName == "response"))
            {
                var href = r.Elements().FirstOrDefault(x => x.Name.LocalName == "href")?.Value?.Trim();
                if (string.IsNullOrEmpty(href)) continue;
                var hrefPath = Uri.TryCreate(href, UriKind.Absolute, out var u) ? u.AbsolutePath : href;
                hrefPath = Uri.UnescapeDataString(hrefPath).TrimEnd('/');
                if (string.IsNullOrEmpty(hrefPath)) hrefPath = "/";
                if (hrefPath.Equals(reqNorm, StringComparison.OrdinalIgnoreCase)) continue;

                var isDir = r.Descendants().Any(x => x.Name.LocalName == "collection");
                var name = hrefPath.Split('/', StringSplitOptions.RemoveEmptyEntries).LastOrDefault() ?? hrefPath;
                var sizeStr = r.Descendants().FirstOrDefault(x => x.Name.LocalName == "getcontentlength")?.Value;
                var modStr = r.Descendants().FirstOrDefault(x => x.Name.LocalName == "getlastmodified")?.Value;
                long.TryParse(sizeStr, out var size);
                long modMs = DateTimeOffset.TryParse(modStr, out var dt) ? dt.ToUnixTimeMilliseconds() : 0L;

                entries.Add(new
                {
                    name,
                    fullPath = hrefPath,
                    isDirectory = isDir,
                    size,
                    lastModified = modMs,
                    extension = isDir ? "" : Path.GetExtension(name),
                    url = isDir ? null : $"{baseUrl}{hrefPath}",
                });
            }
            return new { success = true, entries };
        }

        if (op == "rename" && !string.IsNullOrWhiteSpace(newName))
        {
            var parent = cleanPath.Contains('/') ? cleanPath[..cleanPath.LastIndexOf('/')] : "";
            // A newName starting with "/" is a full path on the same server (a move between folders).
            var destPath = newName.StartsWith('/')
                ? string.Join('/', newName.Split('/').Select(Uri.EscapeDataString))
                : $"{parent}/{Uri.EscapeDataString(newName)}";
            req.Headers.Add("Destination", $"{baseUrl}{destPath}");
            req.Headers.Add("Overwrite", "F");
        }

        using var opRes = await DavClient.SendAsync(req);
        return opRes.IsSuccessStatusCode
            ? new { success = true }
            : new { success = false, error = $"WebDAV HTTP {(int)opRes.StatusCode}" };
    }

#pragma warning disable SYSLIB0014 // FtpWebRequest remains built-in with zero NuGet deps for lightweight LAN/FTP bridges
    private static string BuildFtpUri(string host, int port, string cleanPath)
    {
        var segments = cleanPath.Split('/', StringSplitOptions.RemoveEmptyEntries);
        var escapedPath = segments.Length == 0
            ? "/"
            : "/" + string.Join("/", segments.Select(Uri.EscapeDataString));
        return $"ftp://{host}:{port}{escapedPath}";
    }

    private static bool IsTlsRequiredError(WebException ex)
    {
        var msg = ex.Message ?? string.Empty;
        if (ex.Response is FtpWebResponse ftpResp && !string.IsNullOrWhiteSpace(ftpResp.StatusDescription))
        {
            msg = $"{msg} {ftpResp.StatusDescription}";
        }
        return msg.Contains("TLS", StringComparison.OrdinalIgnoreCase)
            || msg.Contains("SSL", StringComparison.OrdinalIgnoreCase)
            || msg.Contains("encrypt", StringComparison.OrdinalIgnoreCase)
            || msg.Contains("cleartext", StringComparison.OrdinalIgnoreCase)
            || msg.Contains("secure", StringComparison.OrdinalIgnoreCase);
    }

    private static async Task<object> HandleFtpAsync(
        bool useSsl, bool allowTlsUpgrade, bool usePassive, string host, int port, string user, string account, string? secret, string remotePath, string op, string? newName, string? localPath)
    {
        return await Task.Run<object>(() =>
        {
            if (!string.IsNullOrWhiteSpace(account))
            {
                return ExecuteFtpWithAccount(useSsl, allowTlsUpgrade, host, port, user, account, secret, remotePath, op, newName, localPath);
            }
            try
            {
                return ExecuteFtpOp(useSsl, usePassive, host, port, user, secret, remotePath, op, newName, localPath);
            }
            catch (WebException wex) when (!useSsl && allowTlsUpgrade && IsTlsRequiredError(wex))
            {
                return ExecuteFtpOp(true, usePassive, host, port, user, secret, remotePath, op, newName, localPath);
            }
        });
    }

    private static (int Code, string Message) ReadFtpReply(StreamReader reader)
    {
        var first = reader.ReadLine();
        if (first == null) return (0, "Connection closed by FTP server");
        if (first.Length < 3 || !int.TryParse(first[..3], out var code))
        {
            return (0, first);
        }
        var sb = new StringBuilder(first);
        // Multi-line RFC 959 reply: "NNN-..." continues until "NNN ..."
        if (first.Length >= 4 && first[3] == '-')
        {
            var endPrefix = $"{first[..3]} ";
            while (reader.ReadLine() is { } line)
            {
                sb.Append('\n').Append(line);
                if (line.StartsWith(endPrefix, StringComparison.Ordinal)) break;
            }
        }
        return (code, sb.ToString());
    }

    private static (int Code, string Message) SendFtpCmd(StreamWriter writer, StreamReader reader, string cmd)
    {
        writer.Write(cmd);
        writer.Write("\r\n");
        writer.Flush();
        return ReadFtpReply(reader);
    }

    private static bool IsPrivateOrZeroIpv4(string ip)
    {
        if (ip == "0.0.0.0" || ip.StartsWith("127.", StringComparison.Ordinal) || ip.StartsWith("10.", StringComparison.Ordinal) || ip.StartsWith("192.168.", StringComparison.Ordinal))
            return true;
        if (ip.StartsWith("172.", StringComparison.Ordinal))
        {
            var parts = ip.Split('.');
            if (parts.Length == 4 && int.TryParse(parts[1], out var second) && second >= 16 && second <= 31)
                return true;
        }
        return false;
    }

    private static TcpClient OpenPasvDataClient(StreamWriter writer, StreamReader reader, string controlHost)
    {
        var (code, msg) = SendFtpCmd(writer, reader, "PASV");
        if (code != 227) throw new InvalidOperationException($"FTP PASV failed: {msg}");
        var m = Regex.Match(msg, @"\((\d+),(\d+),(\d+),(\d+),(\d+),(\d+)\)");
        if (!m.Success) throw new InvalidOperationException($"Could not parse FTP PASV response: {msg}");
        var pasvIp = $"{m.Groups[1].Value}.{m.Groups[2].Value}.{m.Groups[3].Value}.{m.Groups[4].Value}";
        var pasvPort = int.Parse(m.Groups[5].Value, CultureInfo.InvariantCulture) * 256 + int.Parse(m.Groups[6].Value, CultureInfo.InvariantCulture);
        var targetHost = IsPrivateOrZeroIpv4(pasvIp) && !IsPrivateOrZeroIpv4(controlHost) ? controlHost : pasvIp;
        var dataClient = new TcpClient { ReceiveTimeout = 10 * 60_000, SendTimeout = 10 * 60_000 };
        if (!dataClient.ConnectAsync(targetHost, pasvPort).Wait(30_000))
        {
            dataClient.Dispose();
            throw new TimeoutException($"Timed out opening FTP data connection to {targetHost}:{pasvPort}");
        }
        return dataClient;
    }

    /// <summary>SIZE result from an account-code (ACCT) session; -1 = unknown / not there.</summary>
    private sealed record FtpSizeResult(long Size);

    /// <summary>An ACCT-session upload whose final "226" never came (or the link broke at the end).</summary>
    private sealed class FtpUploadUnconfirmedException(bool useSsl, long total, long resumedFrom, Exception inner)
        : IOException(inner.Message, inner)
    {
        public bool UseSsl { get; } = useSsl;
        public long Total { get; } = total;
        public long ResumedFrom { get; } = resumedFrom;
    }

    private static object ExecuteFtpWithAccount(
        bool useSsl, bool allowTlsUpgrade, string host, int port, string user, string account, string? secret, string remotePath, string op, string? newName, string? localPath)
    {
        try
        {
            return ExecuteFtpWithAccountCore(useSsl, allowTlsUpgrade, host, port, user, account, secret, remotePath, op, newName, localPath);
        }
        catch (FtpUploadUnconfirmedException u)
        {
            // The upload session is closed now, so a fresh login (servers often allow only one) can look:
            // if every byte is there, it's done — don't let the page send it again.
            long SizeNow()
            {
                try
                {
                    return RunFtpAccountSession(u.UseSsl, host, port, user, account, secret, remotePath, "size", null, null) is FtpSizeResult r ? r.Size : -1;
                }
                catch
                {
                    return -1;
                }
            }
            if (PollArrivedWhole(SizeNow, u.Total))
                return new { success = true, verifiedBySize = true, resumedFrom = u.ResumedFrom };
            throw;
        }
    }

    private static object ExecuteFtpWithAccountCore(
        bool useSsl, bool allowTlsUpgrade, string host, int port, string user, string account, string? secret, string remotePath, string op, string? newName, string? localPath)
    {
        try
        {
            return RunFtpAccountSession(useSsl, host, port, user, account, secret, remotePath, op, newName, localPath);
        }
        catch (InvalidOperationException ex) when (!useSsl && allowTlsUpgrade && (
            ex.Message.Contains("TLS", StringComparison.OrdinalIgnoreCase)
            || ex.Message.Contains("SSL", StringComparison.OrdinalIgnoreCase)
            || ex.Message.Contains("encrypt", StringComparison.OrdinalIgnoreCase)
            || ex.Message.Contains("cleartext", StringComparison.OrdinalIgnoreCase)
            || ex.Message.Contains("secure", StringComparison.OrdinalIgnoreCase)))
        {
            return RunFtpAccountSession(true, host, port, user, account, secret, remotePath, op, newName, localPath);
        }
    }

    private static object RunFtpAccountSession(
        bool useSsl, string host, int port, string user, string account, string? secret, string remotePath, string op, string? newName, string? localPath)
    {
        using var control = new TcpClient { ReceiveTimeout = 30_000, SendTimeout = 30_000 };
        if (!control.ConnectAsync(host, port).Wait(30_000))
        {
            return new { success = false, error = $"Timed out connecting to {host}:{port}" };
        }

        Stream ctrlStream = control.GetStream();
        var reader = new StreamReader(ctrlStream, Encoding.UTF8, false, 4096, leaveOpen: true);
        var writer = new StreamWriter(ctrlStream, new UTF8Encoding(false), 4096, leaveOpen: true) { NewLine = "\r\n" };

        try
        {
            var greeting = ReadFtpReply(reader);
            if (greeting.Code < 200 || greeting.Code >= 300)
            {
                return new { success = false, error = $"FTP greeting failed: {greeting.Message}" };
            }

            if (useSsl)
            {
                var auth = SendFtpCmd(writer, reader, "AUTH TLS");
                if (auth.Code != 234) return new { success = false, error = $"FTP AUTH TLS failed: {auth.Message}" };
                var ssl = new SslStream(ctrlStream, leaveInnerStreamOpen: false);
                ssl.AuthenticateAsClient(host);
                ctrlStream = ssl;
                reader = new StreamReader(ctrlStream, Encoding.UTF8, false, 4096, leaveOpen: true);
                writer = new StreamWriter(ctrlStream, new UTF8Encoding(false), 4096, leaveOpen: true) { NewLine = "\r\n" };
                SendFtpCmd(writer, reader, "PBSZ 0");
                SendFtpCmd(writer, reader, "PROT P");
            }

            var loginUser = string.IsNullOrEmpty(user) ? "anonymous" : user;
            var uReply = SendFtpCmd(writer, reader, $"USER {loginUser}");
            if (uReply.Code >= 400) throw new InvalidOperationException(uReply.Message);

            var needAcct = uReply.Code == 332;
            if (uReply.Code == 331)
            {
                var pReply = SendFtpCmd(writer, reader, $"PASS {secret ?? string.Empty}");
                if (pReply.Code >= 400) throw new InvalidOperationException(pReply.Message);
                needAcct = pReply.Code == 332;
            }

            if (needAcct)
            {
                var aReply = SendFtpCmd(writer, reader, $"ACCT {account}");
                if (aReply.Code >= 400) throw new InvalidOperationException(aReply.Message);
            }

            var clean = "/" + (remotePath ?? "/").TrimStart('/');

            if (op == "list")
            {
                SendFtpCmd(writer, reader, "TYPE A");
                if (clean != "/")
                {
                    var cwd = SendFtpCmd(writer, reader, $"CWD {clean}");
                    if (cwd.Code >= 400) return new { success = false, error = cwd.Message };
                }
                using var dataClient = OpenPasvDataClient(writer, reader, host);
                var listReply = SendFtpCmd(writer, reader, "LIST");
                if (listReply.Code is not (125 or 150)) return new { success = false, error = listReply.Message };

                var entries = new List<object>();
                Stream dataStream = dataClient.GetStream();
                if (useSsl)
                {
                    var dataSsl = new SslStream(dataStream, leaveInnerStreamOpen: false);
                    dataSsl.AuthenticateAsClient(host);
                    dataStream = dataSsl;
                }
                using (var dataReader = new StreamReader(dataStream, Encoding.UTF8))
                {
                    while (dataReader.ReadLine() is { } line)
                    {
                        var parsed = ParseFtpListLine(line, clean);
                        if (parsed != null) entries.Add(parsed);
                    }
                }
                ReadFtpReply(reader); // 226 Transfer complete
                return new { success = true, entries };
            }

            if (op == "download_to_local" && !string.IsNullOrWhiteSpace(localPath))
            {
                SendFtpCmd(writer, reader, "TYPE I");
                var offset = CurrentOffset.Value;
                var resume = offset > 0 && File.Exists(localPath) && new FileInfo(localPath).Length == offset;
                using var dataClient = OpenPasvDataClient(writer, reader, host);
                // Resume: REST tells the server to start the next RETR at this byte.
                if (resume && SendFtpCmd(writer, reader, $"REST {offset.ToString(CultureInfo.InvariantCulture)}").Code != 350) resume = false;
                var retr = SendFtpCmd(writer, reader, $"RETR {clean}");
                if (retr.Code is not (125 or 150)) return new { success = false, error = retr.Message };
                var dir = Path.GetDirectoryName(localPath);
                if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
                if (resume) CurrentProgress.Value?.Add(offset);
                Stream dataStream = dataClient.GetStream();
                if (useSsl)
                {
                    var dataSsl = new SslStream(dataStream, leaveInnerStreamOpen: false);
                    dataSsl.AuthenticateAsClient(host);
                    dataStream = dataSsl;
                }
                using (dataStream)
                using (var fs = new FileStream(localPath, resume ? FileMode.Append : FileMode.Create, FileAccess.Write, FileShare.None))
                {
                    FastTransferService.Copy(dataStream, fs, CurrentProgress.Value);
                }
                ReadFtpReply(reader);
                return new { success = true, localPath, resumedFrom = resume ? offset : 0 };
            }

            if (op == "upload_from_local" && !string.IsNullOrWhiteSpace(localPath) && File.Exists(localPath))
            {
                SendFtpCmd(writer, reader, "TYPE I");
                var total = new FileInfo(localPath).Length;
                var offset = CurrentOffset.Value;
                if (offset > 0)
                {
                    var there = SendFtpCmd(writer, reader, $"SIZE {clean}");
                    var digits = there.Message.Length > 4 ? there.Message[4..].Trim() : string.Empty;
                    if (there.Code == 213 && long.TryParse(digits, NumberStyles.Integer, CultureInfo.InvariantCulture, out var have))
                    {
                        if (have == total) return new { success = true, verifiedBySize = true, resumedFrom = total };
                        offset = CheckedResumeOffset(have, total);
                    }
                }
                var resume = offset > 0 && offset < total;
                using var dataClient = OpenPasvDataClient(writer, reader, host);
                // Resume: APPE adds to the end of the partial file already on the server.
                var stor = SendFtpCmd(writer, reader, resume ? $"APPE {clean}" : $"STOR {clean}");
                if (resume && stor.Code >= 500)
                {
                    resume = false;
                    stor = SendFtpCmd(writer, reader, $"STOR {clean}");
                }
                if (stor.Code is not (125 or 150)) return new { success = false, error = stor.Message };
                Stream dataStream = dataClient.GetStream();
                if (useSsl)
                {
                    var dataSsl = new SslStream(dataStream, leaveInnerStreamOpen: false);
                    dataSsl.AuthenticateAsClient(host);
                    dataStream = dataSsl;
                }
                (int Code, string Message) done;
                try
                {
                    using (dataStream)
                    using (var fs = new FileStream(localPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
                    {
                        if (resume)
                        {
                            fs.Seek(offset, SeekOrigin.Begin);
                            CurrentProgress.Value?.Add(offset);
                        }
                        FastTransferService.Copy(fs, dataStream, CurrentProgress.Value);
                        // Say goodbye properly: some servers treat a TLS upload that just stops as cut off, and discard it.
                        if (dataStream is SslStream tls)
                        {
                            tls.Flush();
                            try { tls.ShutdownAsync().GetAwaiter().GetResult(); } catch (IOException) { /* server already closed */ }
                        }
                    }
                    // Some servers take minutes to confirm a big upload (flushing, scanning, moving it into place).
                    // Waiting is not failing: give the final reply plenty of time before checking the file itself.
                    control.ReceiveTimeout = FtpFinalReplyWaitMs;
                    done = ReadFtpReply(reader);
                }
                catch (Exception ex)
                {
                    // The link broke, often right at the end after every byte landed. The caller checks the
                    // server (on a fresh login, once this one is closed) before calling it a failure.
                    throw new FtpUploadUnconfirmedException(useSsl, total, resume ? offset : 0, ex);
                }
                // 226/250 = stored. Anything else (lost reply = 0, 426 aborted, 451 local error) is unconfirmed.
                if (done.Code is not (226 or 250))
                    throw new FtpUploadUnconfirmedException(useSsl, total, resume ? offset : 0,
                        new IOException(done.Code == 0 ? "Connection closed before the server confirmed the upload" : done.Message));
                return new { success = true, resumedFrom = resume ? offset : 0 };
            }

            if (op == "size")
            {
                SendFtpCmd(writer, reader, "TYPE I");
                var sz = SendFtpCmd(writer, reader, $"SIZE {clean}");
                // Reply text keeps its code: "213 1048576".
                var digits = sz.Message.Length > 4 ? sz.Message[4..].Trim() : string.Empty;
                return new FtpSizeResult(sz.Code == 213 && long.TryParse(digits, NumberStyles.Integer, CultureInfo.InvariantCulture, out var n) ? n : -1);
            }

            if (op == "mkdir")
            {
                var mkd = SendFtpCmd(writer, reader, $"MKD {clean}");
                return mkd.Code < 400 ? new { success = true } : new { success = false, error = mkd.Message };
            }

            if (op == "rename" && !string.IsNullOrWhiteSpace(newName))
            {
                var rnfr = SendFtpCmd(writer, reader, $"RNFR {clean}");
                if (rnfr.Code >= 400) return new { success = false, error = rnfr.Message };
                var parent = clean.Contains('/') ? clean[..clean.LastIndexOf('/')] : "";
                var target = newName.StartsWith('/') ? newName : $"{parent}/{newName}";
                var rnto = SendFtpCmd(writer, reader, $"RNTO {target}");
                return rnto.Code < 400 ? new { success = true } : new { success = false, error = rnto.Message };
            }

            if (op == "delete")
            {
                var dele = SendFtpCmd(writer, reader, $"DELE {clean}");
                if (dele.Code < 400) return new { success = true };
                var rmd = SendFtpCmd(writer, reader, $"RMD {clean}");
                return rmd.Code < 400 ? new { success = true } : new { success = false, error = rmd.Message };
            }

            return new { success = false, error = $"Unsupported FTP op: {op}" };
        }
        finally
        {
            try { writer.Write("QUIT\r\n"); writer.Flush(); } catch { /* ignore */ }
            try { ctrlStream.Dispose(); } catch { /* ignore */ }
        }
    }

    private static object ExecuteFtpOp(
        bool useSsl, bool usePassive, string host, int port, string user, string? secret, string remotePath, string op, string? newName, string? localPath)
    {
        var clean = "/" + (remotePath ?? "/").TrimStart('/');
        var uri = BuildFtpUri(host, port, clean);
        var req = (FtpWebRequest)WebRequest.Create(uri);
        req.EnableSsl = useSsl;
        req.UsePassive = usePassive;
        req.UseBinary = true;
        // Default is 100 s per call with no feedback; a dead host should fail fast. Transfers keep a
        // long read/write window so big files are not cut off.
        req.Timeout = 30_000;
        req.ReadWriteTimeout = 10 * 60_000;
        req.Credentials = new NetworkCredential(string.IsNullOrEmpty(user) ? "anonymous" : user, secret ?? string.Empty);

        if (op == "download_to_local" && !string.IsNullOrWhiteSpace(localPath))
        {
            var dir = Path.GetDirectoryName(localPath);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            long size = -1;
            try
            {
                var sizeReq = NewFtpRequest(uri, useSsl, usePassive, user, secret, WebRequestMethods.Ftp.GetFileSize);
                using var sr = (FtpWebResponse)sizeReq.GetResponse();
                size = sr.ContentLength;
            }
            catch { /* SIZE not supported: plain download */ }
            if (CurrentProgress.Value is { } fp && size > 0) fp.Total = size;
            // Resume: the local file already holds the first `offset` bytes — fetch only the rest (REST).
            var offset = CurrentOffset.Value;
            var have = File.Exists(localPath) ? new FileInfo(localPath!).Length : 0;
            var resume = offset > 0 && have == offset && (size <= 0 || offset < size);
            if (offset > 0 && size > 0 && have == size)
                return new { success = true, localPath, resumedFrom = size };
            // Big files: several connections each fetch a slice (REST offset) — much faster on long-distance links.
            if (!resume && size >= SegmentedFtpFromBytes && TrySegmentedFtpDownload(uri, useSsl, usePassive, user, secret, size, localPath!))
                return new { success = true, localPath, segmented = true };
            req.Method = WebRequestMethods.Ftp.DownloadFile;
            if (resume)
            {
                req.ContentOffset = offset;
                CurrentProgress.Value?.Add(offset);
            }
            using var dlRes = (FtpWebResponse)req.GetResponse();
            using var rs = dlRes.GetResponseStream() ?? Stream.Null;
            using var fs = new FileStream(localPath!, resume ? FileMode.Append : FileMode.Create, FileAccess.Write, FileShare.None, 1 << 20);
            FastTransferService.Copy(rs, fs, CurrentProgress.Value);
            return new { success = true, localPath, resumedFrom = resume ? offset : 0 };
        }
        if (op == "upload_from_local" && !string.IsNullOrWhiteSpace(localPath) && File.Exists(localPath))
        {
            using var fs = new FileStream(localPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite, 1 << 20);
            var total = fs.Length;
            // Resume: the server already holds the first `offset` bytes — append the rest (APPE).
            var offset = CurrentOffset.Value;
            if (offset > 0)
            {
                // The page's listing can be stale: ask again right before writing. Whole = done, touch nothing.
                var have = FtpRemoteSize(uri, useSsl, usePassive, user, secret);
                if (have == total) return new { success = true, verifiedBySize = true, resumedFrom = total };
                if (have >= 0) offset = CheckedResumeOffset(have, total);
            }
            var resume = offset > 0 && offset < total;
            Stream reqStream;
            if (resume)
            {
                try
                {
                    req.Method = WebRequestMethods.Ftp.AppendFile;
                    req.Timeout = FtpFinalReplyWaitMs; // also how long the final "226" may take
                    req.ContentLength = total - offset;
                    reqStream = req.GetRequestStream();
                    fs.Seek(offset, SeekOrigin.Begin);
                    CurrentProgress.Value?.Add(offset);
                }
                catch (WebException wex) when (wex.Response is FtpWebResponse r && (int)r.StatusCode >= 500)
                {
                    // Server won't append: send the whole file over the top instead.
                    resume = false;
                    req = NewFtpRequest(uri, useSsl, usePassive, user, secret, WebRequestMethods.Ftp.UploadFile);
                    req.Timeout = FtpFinalReplyWaitMs;
                    req.ContentLength = total;
                    reqStream = req.GetRequestStream();
                }
            }
            else
            {
                req.Method = WebRequestMethods.Ftp.UploadFile;
                req.Timeout = FtpFinalReplyWaitMs;
                req.ContentLength = total;
                reqStream = req.GetRequestStream();
            }
            try
            {
                FastTransferService.Copy(fs, reqStream, CurrentProgress.Value);
            }
            catch (Exception ex)
            {
                try { reqStream.Dispose(); } catch { /* already broken */ }
                // The data link often breaks right at the end, after every byte reached the server.
                // Look before reporting a failure — a "failed" upload gets sent again.
                if (FtpArrivedWhole(uri, useSsl, usePassive, user, secret, total))
                    return new { success = true, verifiedBySize = true, resumedFrom = resume ? offset : 0 };
                throw UploadBroken(ex);
            }
            // Closing the data stream waits for the server's final reply, so it sits inside the check below.
            try
            {
                reqStream.Close();
                using var _ = (FtpWebResponse)req.GetResponse();
            }
            catch (Exception ex)
            {
                if (!FtpArrivedWhole(uri, useSsl, usePassive, user, secret, total)) throw UploadBroken(ex);
                // Every byte landed but the "226 Transfer complete" reply got lost (the idle control
                // connection is often cut on long uploads). The file is whole — don't make the page resend it.
                return new { success = true, verifiedBySize = true, resumedFrom = resume ? offset : 0 };
            }
            return new { success = true, resumedFrom = resume ? offset : 0 };
        }

        if (op == "list")
        {
            req.Method = WebRequestMethods.Ftp.ListDirectoryDetails;
            using var res = (FtpWebResponse)req.GetResponse();
            using var reader = new StreamReader(res.GetResponseStream() ?? Stream.Null);
            var entries = new List<object>();
            while (reader.ReadLine() is { } line)
            {
                var parsed = ParseFtpListLine(line, clean);
                if (parsed != null) entries.Add(parsed);
            }
            return new { success = true, entries };
        }
        if (op == "mkdir")
        {
            req.Method = WebRequestMethods.Ftp.MakeDirectory;
            using var _ = (FtpWebResponse)req.GetResponse();
            return new { success = true };
        }
        if (op == "rename" && !string.IsNullOrWhiteSpace(newName))
        {
            req.Method = WebRequestMethods.Ftp.Rename;
            req.RenameTo = newName;
            using var _ = (FtpWebResponse)req.GetResponse();
            return new { success = true };
        }
        if (op == "delete")
        {
            req.Method = WebRequestMethods.Ftp.DeleteFile;
            try { using var _ = (FtpWebResponse)req.GetResponse(); }
            catch
            {
                var reqDir = (FtpWebRequest)WebRequest.Create(uri);
                reqDir.EnableSsl = useSsl;
                reqDir.UsePassive = usePassive;
                reqDir.Timeout = 30_000;
                reqDir.Credentials = new NetworkCredential(string.IsNullOrEmpty(user) ? "anonymous" : user, secret ?? string.Empty);
                reqDir.Method = WebRequestMethods.Ftp.RemoveDirectory;
                using var _2 = (FtpWebResponse)reqDir.GetResponse();
            }
            return new { success = true };
        }
        return new { success = false, error = $"Unsupported FTP op: {op}" };
    }
#pragma warning restore SYSLIB0014

    private static object? ParseFtpListLine(string line, string parent)
    {
        if (string.IsNullOrWhiteSpace(line)) return null;
        var parts = line.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        if (parts.Length < 4) return null;

        bool isDir = line[0] == 'd' || line.Contains("<DIR>", StringComparison.OrdinalIgnoreCase);
        long size = 0;
        string name;

        long modified = 0;
        if (parts[0].Length >= 10 && (parts[0][0] == 'd' || parts[0][0] == '-' || parts[0][0] == 'l') && parts.Length >= 9)
        {
            long.TryParse(parts[4], NumberStyles.Integer, CultureInfo.InvariantCulture, out size);
            name = string.Join(' ', parts.Skip(8));
            // Symlinks list as "name -> target".
            if (parts[0][0] == 'l')
            {
                var arrow = name.IndexOf(" -> ", StringComparison.Ordinal);
                if (arrow > 0) name = name[..arrow];
            }
            // "Nov 24 21:05" (this year) or "Nov 24  2025".
            var stamp = $"{parts[5]} {parts[6]} {parts[7]}";
            if (DateTime.TryParseExact(stamp, new[] { "MMM d HH:mm", "MMM dd HH:mm", "MMM d yyyy", "MMM dd yyyy" },
                    CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal | DateTimeStyles.AllowWhiteSpaces, out var dt))
            {
                if (!parts[7].Contains(':') || dt <= DateTime.UtcNow.AddDays(2)) modified = new DateTimeOffset(dt.ToUniversalTime()).ToUnixTimeMilliseconds();
                else modified = new DateTimeOffset(dt.AddYears(-1).ToUniversalTime()).ToUnixTimeMilliseconds();
            }
        }
        else
        {
            if (!isDir) long.TryParse(parts[2], NumberStyles.Integer, CultureInfo.InvariantCulture, out size);
            name = string.Join(' ', parts.Skip(3));
        }
        if (name == "." || name == "..") return null;

        var prefix = parent.EndsWith('/') ? parent : parent + "/";
        return new
        {
            name,
            fullPath = $"{prefix}{name}",
            isDirectory = isDir,
            size,
            lastModified = modified,
            extension = isDir ? "" : Path.GetExtension(name),
        };
    }

    private static async Task<object> HandleSftpAsync(string host, int port, string user, string remotePath, string op, string? newName, string? localPath)
    {
        return await Task.Run<object>(() =>
        {
            var sftpExe = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), "OpenSSH", "sftp.exe");
            if (!File.Exists(sftpExe))
            {
                return new { success = false, error = "Windows OpenSSH sftp.exe not installed on this PC." };
            }
            if (op != "list") return RunSftpCommand(sftpExe, host, port, user, remotePath, op, newName, localPath);

            var target = string.IsNullOrWhiteSpace(user) ? host : $"{user}@{host}";
            var psi = new ProcessStartInfo(sftpExe, $"-o BatchMode=yes -o ConnectTimeout=8 -P {port} {target}")
            {
                RedirectStandardInput = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                UseShellExecute = false,
                CreateNoWindow = true,
            };
            using var proc = Process.Start(psi);
            if (proc == null) return new { success = false, error = "Could not launch sftp.exe" };
            var clean = string.IsNullOrWhiteSpace(remotePath) ? "." : remotePath;
            proc.StandardInput.WriteLine($"ls -l \"{clean}\"");
            proc.StandardInput.WriteLine("bye");
            proc.StandardInput.Close();

            var stdout = proc.StandardOutput.ReadToEnd();
            var stderr = proc.StandardError.ReadToEnd();
            proc.WaitForExit(15_000);
            if (proc.ExitCode != 0 && string.IsNullOrWhiteSpace(stdout))
            {
                return new
                {
                    success = false,
                    error = string.IsNullOrWhiteSpace(stderr)
                        ? "SFTP batch requires configured SSH keys/agent (Password promptless auth unavailable)."
                        : stderr.Trim(),
                };
            }

            var entries = new List<object>();
            foreach (var raw in stdout.Split('\n'))
            {
                var line = raw.Trim();
                if (line.StartsWith("sftp>") || string.IsNullOrWhiteSpace(line)) continue;
                var parsed = ParseFtpListLine(line, clean == "." ? "/" : clean);
                if (parsed != null) entries.Add(parsed);
            }
            return new { success = true, entries };
        });
    }

    /// <summary>One SFTP change (get/put/mkdir/rename/delete) over the same key-based OpenSSH batch as browsing.</summary>
    private static object RunSftpCommand(string sftpExe, string host, int port, string user, string remotePath, string op, string? newName, string? localPath)
    {
        static string Q(string v) => "\"" + v.Replace("\"", "\\\"") + "\"";
        var clean = "/" + (remotePath ?? "/").TrimStart('/');
        var lines = new List<string>();
        switch (op)
        {
            case "download_to_local" when !string.IsNullOrWhiteSpace(localPath):
                var dir = Path.GetDirectoryName(localPath);
                if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
                // Resume: reget carries on from the local partial file's size.
                var dlResume = CurrentOffset.Value > 0 && File.Exists(localPath) && new FileInfo(localPath!).Length == CurrentOffset.Value;
                lines.Add($"{(dlResume ? "reget" : "get")} {Q(clean)} {Q(localPath!)}");
                break;
            case "upload_from_local" when !string.IsNullOrWhiteSpace(localPath) && File.Exists(localPath):
                // Resume: reput carries on from the server's partial file's size.
                lines.Add($"{(CurrentOffset.Value > 0 ? "reput" : "put")} {Q(localPath!)} {Q(clean)}");
                break;
            case "mkdir":
                lines.Add($"mkdir {Q(clean)}");
                break;
            case "rename" when !string.IsNullOrWhiteSpace(newName):
                var parent = clean.Contains('/') ? clean[..clean.LastIndexOf('/')] : "";
                var target = newName!.StartsWith('/') ? newName : $"{parent}/{newName}";
                lines.Add($"rename {Q(clean)} {Q(target)}");
                break;
            case "delete":
                // "-" prefix: keep going when rm fails because it is a folder, then try rmdir.
                lines.Add($"-rm {Q(clean)}");
                lines.Add($"-rmdir {Q(clean)}");
                break;
            default:
                return new { success = false, error = $"Unsupported SFTP op: {op}" };
        }
        var target2 = string.IsNullOrWhiteSpace(user) ? host : $"{user}@{host}";
        var psi = new ProcessStartInfo(sftpExe, $"-o BatchMode=yes -o ConnectTimeout=8 -P {port} -b - {target2}")
        {
            RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
            UseShellExecute = false, CreateNoWindow = true,
        };
        using var proc = Process.Start(psi);
        if (proc == null) return new { success = false, error = "Could not launch sftp.exe" };
        foreach (var l in lines) proc.StandardInput.WriteLine(l);
        proc.StandardInput.WriteLine("bye");
        proc.StandardInput.Close();
        var stderrTask = proc.StandardError.ReadToEndAsync();
        proc.StandardOutput.ReadToEnd();
        proc.WaitForExit(10 * 60_000);
        var stderr = stderrTask.Result;
        // A failed get can leave a partial file behind, so the exit code decides, not the file being there.
        if (op == "download_to_local") return proc.ExitCode == 0 && File.Exists(localPath) ? (object)new { success = true, localPath, resumedFrom = CurrentOffset.Value } : new { success = false, error = stderr.Trim() is { Length: > 0 } e1 ? e1 : "SFTP download failed" };
        return proc.ExitCode == 0 ? (object)new { success = true } : new { success = false, error = stderr.Trim() is { Length: > 0 } e2 ? e2 : "SFTP command failed" };
    }

    private const long SegmentedFtpFromBytes = 48L * 1024 * 1024;
    private const int FtpSegments = 4;

    /// <summary>
    /// Copy a file (SMB share ⇄ this PC). `resumeFrom` > 0 and `to` already holding exactly that many bytes
    /// = copy only the rest onto its end. Returns the byte it started from.
    /// </summary>
    private static long CopyFileWithProgress(string from, string to, long resumeFrom = 0)
    {
        var dir = Path.GetDirectoryName(to);
        if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
        using var src = new FileStream(from, FileMode.Open, FileAccess.Read, FileShare.ReadWrite, 1 << 20, FileOptions.SequentialScan);
        if (CurrentProgress.Value is { } p) p.Total = src.Length;
        var resume = resumeFrom > 0 && resumeFrom < src.Length && File.Exists(to) && new FileInfo(to).Length == resumeFrom;
        using var dst = new FileStream(to, resume ? FileMode.Open : FileMode.Create, FileAccess.Write, FileShare.None, 1 << 20);
        if (resume)
        {
            src.Seek(resumeFrom, SeekOrigin.Begin);
            dst.Seek(resumeFrom, SeekOrigin.Begin);
            CurrentProgress.Value?.Add(resumeFrom);
        }
        FastTransferService.Copy(src, dst, CurrentProgress.Value);
        return resume ? resumeFrom : 0;
    }

    /// <summary>Reports bytes as HttpClient pulls an upload body.</summary>
    private sealed class ProgressReadStream : Stream
    {
        private readonly Stream _inner;
        private readonly FastTransferService.Progress? _p;
        public ProgressReadStream(Stream inner, FastTransferService.Progress? p) { _inner = inner; _p = p; }
        public override bool CanRead => true;
        public override bool CanSeek => _inner.CanSeek;
        public override bool CanWrite => false;
        public override long Length => _inner.Length;
        public override long Position { get => _inner.Position; set => _inner.Position = value; }
        public override int Read(byte[] b, int o, int c) { var n = _inner.Read(b, o, c); _p?.Add(n); return n; }
        public override async ValueTask<int> ReadAsync(Memory<byte> b, System.Threading.CancellationToken ct = default)
        { var n = await _inner.ReadAsync(b, ct).ConfigureAwait(false); _p?.Add(n); return n; }
        public override void Flush() { }
        public override long Seek(long o, SeekOrigin so) => _inner.Seek(o, so);
        public override void SetLength(long v) => throw new NotSupportedException();
        public override void Write(byte[] b, int o, int c) => throw new NotSupportedException();
    }

#pragma warning disable SYSLIB0014
    /// <summary>The server's size for a file (SIZE), or -1 when it can't say.</summary>
    private static long FtpRemoteSize(string uri, bool useSsl, bool usePassive, string user, string? secret)
    {
        try
        {
            var r = NewFtpRequest(uri, useSsl, usePassive, user, secret, WebRequestMethods.Ftp.GetFileSize);
            using var res = (FtpWebResponse)r.GetResponse();
            return res.ContentLength;
        }
        catch
        {
            return -1;
        }
    }

    /// <summary>Where to carry on from, given what the server holds now. Never writes over a bigger file.</summary>
    private static long CheckedResumeOffset(long have, long total) => have <= total
        ? have
        : throw new IOException("The file on the server is bigger than the one being sent, so it was left alone.");

    /// <summary>
    /// An upload that failed after sending started. Deliberately not a WebException: those can trigger the
    /// "server wants TLS" fallback, which would send the whole file again from the start.
    /// </summary>
    private static IOException UploadBroken(Exception ex)
    {
        var said = ((ex as WebException)?.Response as FtpWebResponse)?.StatusDescription?.Trim();
        return new IOException(string.IsNullOrEmpty(said) ? ex.Message : said, ex);
    }

    /// <summary>How long the server may take to send "226 Transfer complete" after the last byte.</summary>
    private const int FtpFinalReplyWaitMs = 15 * 60_000;

    /// <summary>
    /// After a lost or late final reply: does the server hold all <paramref name="total"/> bytes? Servers can
    /// take a long time to confirm (flushing to disk, virus scans, renaming from a hidden temp name), and a slow
    /// confirmation is not a failure. Keep looking for as long as the file is still growing. Call it failed only
    /// when it is clearly cut short: there and unchanged for a full minute, or not showing up at all for ten.
    /// </summary>
    private static bool FtpArrivedWhole(string uri, bool useSsl, bool usePassive, string user, string? secret, long total)
        => PollArrivedWhole(() => FtpRemoteSize(uri, useSsl, usePassive, user, secret), total);

    /// <summary>Poll a server-side size (-1 = unknown / not there) until it reaches <paramref name="total"/>.</summary>
    private static bool PollArrivedWhole(Func<long> sizeNow, long total)
    {
        if (total <= 0) return false;
        const long StalledMs = 60_000;          // there, wrong size, unchanged this long = really cut off
        const long NeverShowedMs = 10 * 60_000; // missing / size unknown this long = it isn't coming
        var waits = new[] { 0, 2000, 3000, 5000 };
        var clock = Stopwatch.StartNew();
        var last = long.MinValue;
        var lastChange = 0L;
        var sameLooks = 0;
        for (var i = 0; ; i++)
        {
            var wait = i < waits.Length ? waits[i] : 10_000;
            if (wait > 0) Thread.Sleep(wait);
            var size = sizeNow();
            if (size == total) return true;
            if (size != last)
            {
                // Growing (or just appearing) = the server is still working on it: keep waiting, however long.
                last = size;
                lastChange = clock.ElapsedMilliseconds;
                sameLooks = 0;
                continue;
            }
            sameLooks++;
            var still = clock.ElapsedMilliseconds - lastChange;
            if (size > 0 && sameLooks >= 2 && still >= StalledMs) return false;
            if (size <= 0 && still >= NeverShowedMs) return false;
        }
    }

    private static FtpWebRequest NewFtpRequest(string uri, bool useSsl, bool usePassive, string user, string? secret, string method)
    {
        var r = (FtpWebRequest)WebRequest.Create(uri);
        r.Method = method;
        r.EnableSsl = useSsl;
        r.UsePassive = usePassive;
        r.UseBinary = true;
        r.KeepAlive = false;
        r.Timeout = 30_000;
        r.ReadWriteTimeout = 10 * 60_000;
        r.Credentials = new NetworkCredential(string.IsNullOrEmpty(user) ? "anonymous" : user, secret ?? string.Empty);
        return r;
    }

    /// <summary>
    /// Download one file over several FTP connections at once, each starting at its own offset (REST) and
    /// writing its slice in place. Servers that cap connections per login just get fewer workers; if none
    /// can connect, returns false and the caller does a normal single-connection download.
    /// </summary>
    private static bool TrySegmentedFtpDownload(string uri, bool useSsl, bool usePassive, string user, string? secret, long size, string localPath)
    {
        var part = localPath + ".plajahpart";
        var progress = CurrentProgress.Value;
        try
        {
            using (var pre = new FileStream(part, FileMode.Create, FileAccess.Write, FileShare.ReadWrite)) pre.SetLength(size);
            using var handle = File.OpenHandle(part, FileMode.Open, FileAccess.Write, FileShare.ReadWrite);
            var segLen = (size + FtpSegments - 1) / FtpSegments;
            var queue = new System.Collections.Concurrent.ConcurrentQueue<(long start, long len)>();
            for (long s0 = 0; s0 < size; s0 += segLen) queue.Enqueue((s0, Math.Min(segLen, size - s0)));
            var failed = 0;
            var connected = 0;

            void Worker()
            {
                var buf = new byte[1 << 20];
                while (queue.TryDequeue(out var seg))
                {
                    long got = 0;
                    FtpWebRequest? r = null;
                    try
                    {
                        r = NewFtpRequest(uri, useSsl, usePassive, user, secret, WebRequestMethods.Ftp.DownloadFile);
                        r.ContentOffset = seg.start;
                        using var res = (FtpWebResponse)r.GetResponse();
                        System.Threading.Interlocked.Increment(ref connected);
                        using var rs = res.GetResponseStream();
                        while (got < seg.len)
                        {
                            var n = rs.Read(buf, 0, (int)Math.Min(buf.Length, seg.len - got));
                            if (n <= 0) break;
                            RandomAccess.Write(handle, buf.AsSpan(0, n), seg.start + got);
                            got += n;
                            progress?.Add(n);
                        }
                        // Stop the server sending the rest of the file past this slice.
                        try { r.Abort(); } catch { }
                        if (got < seg.len) throw new IOException("Connection closed early");
                    }
                    catch
                    {
                        try { r?.Abort(); } catch { }
                        progress?.Reset(got);
                        queue.Enqueue((seg.start, seg.len)); // someone else (or the fallback) takes it
                        System.Threading.Interlocked.Increment(ref failed);
                        return; // this connection is refused or broken: stop using it
                    }
                }
            }

            var workers = Enumerable.Range(0, FtpSegments).Select(_ => Task.Run(Worker)).ToArray();
            Task.WaitAll(workers);
            if (!queue.IsEmpty)
            {
                // Some slices left (server allows fewer connections): finish them one at a time.
                if (connected == 0) { handle.Dispose(); File.Delete(part); progress?.Reset(progress.Done); return false; }
                Worker();
                if (!queue.IsEmpty) throw new IOException("Server kept dropping the download");
            }
            handle.Dispose();
            File.Move(part, localPath, overwrite: true);
            return true;
        }
        catch
        {
            try { if (File.Exists(part)) File.Delete(part); } catch { }
            if (progress != null) progress.Reset(progress.Done);
            return false;
        }
    }
#pragma warning restore SYSLIB0014
}
