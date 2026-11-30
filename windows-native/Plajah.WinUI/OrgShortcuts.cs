using System;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;

namespace Plajah.WinUI;

/// <summary>
/// Org home-screen icons on Windows (web side: services/orgAppIconBrowser.ts, design: services/orgAppIcon.ts).
/// Writes a desktop shortcut with the church's own icon that opens plajah://org/&lt;id&gt; — the package's protocol
/// handler brings Plajah up on that org's page. The .ico lives in the package's LocalState, a real path Explorer can
/// read (writes to %LOCALAPPDATA% are virtualized for packaged apps); the desktop itself is not virtualized.
/// </summary>
internal static class OrgShortcuts
{
    private static readonly Regex OrgIdRe = new("^[A-Za-z0-9_-]{4,64}$");

    /// <summary>plajah://org/&lt;id&gt; → id, else null.</summary>
    public static string? ParseOrgUri(Uri? uri)
    {
        if (uri is null || !string.Equals(uri.Scheme, "plajah", StringComparison.OrdinalIgnoreCase)) return null;
        if (!string.Equals(uri.Host, "org", StringComparison.OrdinalIgnoreCase)) return null;
        var id = uri.AbsolutePath.Trim('/');
        return OrgIdRe.IsMatch(id) ? id : null;
    }

    public static (bool ok, string? error, string? path) Create(string? orgId, string? name, string? pngBase64)
    {
        try
        {
            if (orgId is null || !OrgIdRe.IsMatch(orgId)) return (false, "Unknown organization.", null);
            var label = Sanitize(string.IsNullOrWhiteSpace(name) ? "Plajah" : name!.Trim());

            string? iconPath = null;
            if (!string.IsNullOrEmpty(pngBase64))
            {
                var png = Convert.FromBase64String(pngBase64);
                if (png.Length > 8 && png[0] == 0x89 && png[1] == 0x50)   // PNG signature
                {
                    var dir = Path.Combine(IconRoot(), "OrgIcons");
                    Directory.CreateDirectory(dir);
                    iconPath = Path.Combine(dir, orgId + ".ico");
                    File.WriteAllBytes(iconPath, PngToIco(png));
                }
            }

            var desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
            var file = Path.Combine(desktop, label + ".url");
            var sb = new StringBuilder();
            sb.Append("[InternetShortcut]\r\n");
            sb.Append("URL=plajah://org/").Append(orgId).Append("\r\n");
            if (iconPath != null) sb.Append("IconFile=").Append(iconPath).Append("\r\nIconIndex=0\r\n");
            File.WriteAllText(file, sb.ToString(), Encoding.ASCII);
            return (true, null, file);
        }
        catch (Exception ex)
        {
            return (false, ex.Message, null);
        }
    }

    private static string IconRoot()
    {
        try { return Windows.Storage.ApplicationData.Current.LocalFolder.Path; }
        catch { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Plajah"); }
    }

    /// <summary>A file name Windows accepts, ASCII-only so the .url stays readable everywhere.</summary>
    private static string Sanitize(string s)
    {
        var bad = Path.GetInvalidFileNameChars();
        var sb = new StringBuilder();
        foreach (var c in s) sb.Append(Array.IndexOf(bad, c) >= 0 || c > 0x7e ? ' ' : c);
        var t = Regex.Replace(sb.ToString(), @"\s+", " ").Trim().TrimEnd('.');
        if (t.Length > 60) t = t.Substring(0, 60).Trim();
        return t.Length == 0 ? "Plajah" : t;
    }

    /// <summary>One-image ICO wrapping a PNG (Vista+). The web side sends a 256×256 PNG.</summary>
    private static byte[] PngToIco(byte[] png)
    {
        using var ms = new MemoryStream();
        using var w = new BinaryWriter(ms);
        w.Write((ushort)0); w.Write((ushort)1); w.Write((ushort)1);          // ICONDIR: reserved, type=icon, count
        w.Write((byte)0); w.Write((byte)0);                                   // 0 = 256 px wide / high
        w.Write((byte)0); w.Write((byte)0);                                   // palette, reserved
        w.Write((ushort)1); w.Write((ushort)32);                              // planes, bits per pixel
        w.Write((uint)png.Length); w.Write((uint)22);                         // image size, offset (6 + 16)
        w.Write(png);
        w.Flush();
        return ms.ToArray();
    }
}
