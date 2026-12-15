using System.Net.Sockets;
using System.Text;
using System.Text.Json;

namespace PNGTriggerPuppet;

// Bare-bones HTTP/1.1 for Server: read a request line and body, send one response.
static class Http
{
    internal static byte[]? ReadBody(NetworkStream s, long length)
    {
        var body = new byte[length];
        for (int got = 0, n; got < length; got += n)
            if ((n = s.Read(body, got, (int)length - got)) <= 0) return null;
        return body;
    }

    internal static string? ReadLine(Stream s) // byte by byte, so an upload body after the headers isn't swallowed by a buffer
    {
        var sb = new StringBuilder();
        int b;
        while ((b = s.ReadByte()) != -1 && b != '\n')
            if (b != '\r') sb.Append((char)b);
        return b == -1 && sb.Length == 0 ? null : sb.ToString();
    }

    internal static void SendJson(NetworkStream s, object value) => Send(s, "200 OK", "application/json", JsonSerializer.SerializeToUtf8Bytes(value));

    internal static void Fail(NetworkStream s, string status, string message) => Send(s, status, "text/plain; charset=utf-8", Encoding.UTF8.GetBytes(message));

    internal static void Send(NetworkStream s, string status, string type = "text/plain", ArraySegment<byte> body = default, string extraHeaders = "")
    {
        // pages may be framed only by our own pages (the panel's preview), not by a site tricking clicks into the panel
        if (type.StartsWith("text/html")) extraHeaders += "Content-Security-Policy: frame-ancestors 'self'\r\n";
        Write(s, $"HTTP/1.1 {status}\r\nContent-Type: {type}\r\nContent-Length: {body.Count}\r\nCache-Control: no-cache\r\n{extraHeaders}Connection: close\r\n\r\n");
        s.Write(body);
    }

    internal static void Write(NetworkStream s, string text) => s.Write(Encoding.UTF8.GetBytes(text));

    internal static string Mime(string file) => Path.GetExtension(file).ToLowerInvariant() switch
    {
        ".html" => "text/html; charset=utf-8",
        ".js" => "text/javascript",
        ".css" => "text/css",
        ".json" => "application/json",
        ".svg" => "image/svg+xml",
        ".png" => "image/png",
        ".jpg" or ".jpeg" => "image/jpeg",
        ".webp" => "image/webp",
        ".gif" => "image/gif",
        ".woff2" => "font/woff2",
        _ => "application/octet-stream",
    };
}
