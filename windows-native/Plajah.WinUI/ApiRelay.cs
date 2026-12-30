using System;
using System.Collections.Generic;
using System.Linq;

namespace Plajah.WinUI;

/// <summary>
/// How server calls leave the packaged app.
///
/// The bundled web app is served by mapping plajah.com to wwwroot. WebView2 never raises
/// WebResourceRequested for a host mapped to a folder, so a filter on https://plajah.com/api/* never fires:
/// every /api call was looked up as a file in wwwroot and failed in the page as "Failed to fetch".
/// The page script below sends those calls to an internal host that is NOT mapped, where the event does fire;
/// MainWindow then forwards them to the live server and adds the cross-origin headers the page needs.
/// Kept free of WebView2 types so the relay can be tested outside the app.
/// </summary>
internal static class ApiRelay
{
    public const string Origin = "https://api.plajah";
    public const string Filter = Origin + "/api/*";
    public const string PageOrigin = "https://plajah.com";

    /// <summary>The live address for a relayed call, or null when the address is not ours to forward.</summary>
    public static Uri? Target(Uri relayed) =>
        relayed.GetLeftPart(UriPartial.Authority).Equals(Origin, StringComparison.OrdinalIgnoreCase)
        && relayed.AbsolutePath.StartsWith("/api/", StringComparison.OrdinalIgnoreCase)
            ? new Uri(PageOrigin + relayed.PathAndQuery) : null;

    /// <summary>The relay attaches the person's cookies, so only Plajah's own pages may use it. Fetches carry an
    /// Origin; plain image loads carry only a Referer.</summary>
    public static bool FromPlajahPage(string? origin, string? referer) =>
        !string.IsNullOrEmpty(origin)
            ? origin.Equals(PageOrigin, StringComparison.OrdinalIgnoreCase)
            : referer != null && referer.StartsWith(PageOrigin + "/", StringComparison.OrdinalIgnoreCase);

    public static string PreflightHeaders(string? requestedHeaders) =>
        CorsBase +
        "\r\nAccess-Control-Allow-Methods: GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS" +
        (string.IsNullOrEmpty(requestedHeaders) ? "" : "\r\nAccess-Control-Allow-Headers: " + requestedHeaders) +
        "\r\nAccess-Control-Max-Age: 7200";

    /// <summary>With credentials "*" is not a wildcard, so readable headers are listed by name.</summary>
    public static string ResponseHeaders(IEnumerable<string> names)
    {
        var list = string.Join(", ", names.Distinct(StringComparer.OrdinalIgnoreCase));
        return CorsBase + (list.Length == 0 ? "" : "\r\nAccess-Control-Expose-Headers: " + list);
    }

    private const string CorsBase =
        "Access-Control-Allow-Origin: " + PageOrigin + "\r\nAccess-Control-Allow-Credentials: true\r\nVary: Origin";

    /// <summary>The server's own cross-origin rules describe plajah.com, not the relay; ours replace them.</summary>
    public static bool DropFromResponse(string header) =>
        header.StartsWith("Access-Control-", StringComparison.OrdinalIgnoreCase)
        || header.Equals("Cross-Origin-Resource-Policy", StringComparison.OrdinalIgnoreCase);

    /// <summary>Redirects are resolved against the live address; ones back into /api stay on the relay.</summary>
    public static string Location(Uri target, string location)
    {
        if (!Uri.TryCreate(target, location, out var to)) return location;
        return to.GetLeftPart(UriPartial.Authority).Equals(PageOrigin, StringComparison.OrdinalIgnoreCase)
               && to.AbsolutePath.StartsWith("/api/", StringComparison.OrdinalIgnoreCase)
            ? Origin + to.PathAndQuery + to.Fragment : to.AbsoluteUri;
    }

    /// <summary>Runs before any page code. Only touches plajah.com pages and only their /api addresses.</summary>
    public const string PageScript = """
(function () {
  if (location.origin !== 'https://plajah.com' || window.__plajahApiRelay) return;
  window.__plajahApiRelay = true;
  var RELAY = 'https://api.plajah';
  function relay(u) {
    try {
      var a = new URL(String(u), document.baseURI);
      return a.origin === 'https://plajah.com' && a.pathname.indexOf('/api/') === 0 ? RELAY + a.pathname + a.search : null;
    } catch (e) { return null; }
  }
  var realFetch = window.fetch;
  window.fetch = function (input, init) {
    var isReq = typeof Request !== 'undefined' && input instanceof Request;
    var to = relay(isReq ? input.url : input);
    if (!to) return realFetch.call(this, input, init);
    if (!isReq) return realFetch.call(this, to, fix(init));
    var self = this, req = new Request(input, fix(init));
    var opts = { method: req.method, headers: req.headers, credentials: req.credentials, cache: req.cache, redirect: req.redirect, signal: req.signal, keepalive: req.keepalive };
    if (req.method === 'GET' || req.method === 'HEAD') return realFetch.call(self, to, opts);
    return req.blob().then(function (b) { opts.body = b; return realFetch.call(self, to, opts); });
  };
  // 'same-origin' mode would refuse the relay; the page and the relay are one app.
  function fix(init) { return init && init.mode === 'same-origin' ? Object.assign({}, init, { mode: 'cors' }) : init; }
  var open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    var args = Array.prototype.slice.call(arguments), to = relay(url);
    if (to) args[1] = to;
    return open.apply(this, args);
  };
  if (navigator.sendBeacon) {
    var beacon = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = function (url, data) { return beacon(relay(url) || url, data); };
  }
  // Pictures and media written as /api/… fail once against the bundle, then load through the relay.
  // Asking for them with CORS keeps a canvas that draws them exportable.
  window.addEventListener('error', function (e) {
    var el = e.target;
    if (!el || !/^(IMG|VIDEO|AUDIO)$/.test(el.tagName || '')) return;
    var to = relay(el.currentSrc || el.src);
    if (!to) return;
    e.stopImmediatePropagation();
    el.crossOrigin = 'use-credentials';
    el.src = to;
  }, true);
})();
""";
}
