# Small static server for local preview of web/ (does not run PHP).
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\web')).Path
$types = @{ '.html'='text/html; charset=utf-8'; '.js'='text/javascript; charset=utf-8'; '.css'='text/css; charset=utf-8'; '.json'='application/json; charset=utf-8'; '.jpg'='image/jpeg'; '.svg'='image/svg+xml'; '.omap'='application/octet-stream'; '.ocd'='application/octet-stream'; '.zip'='application/zip' }
$l = New-Object Net.HttpListener
$l.Prefixes.Add('http://localhost:8123/')
$l.Start()
'Running at http://localhost:8123/'
while ($l.IsListening) {
    $c = $l.GetContext()
    try {
        $p = [Uri]::UnescapeDataString($c.Request.Url.AbsolutePath).TrimStart('/')
        if ($p -eq '') { $p = 'index.html' }
        $f = [IO.Path]::GetFullPath((Join-Path $root $p))
        $type = $types[[IO.Path]::GetExtension($f)]
        if ($f.StartsWith($root + '\') -and $type -and (Test-Path -LiteralPath $f -PathType Leaf)) {
            $b = [IO.File]::ReadAllBytes($f)
            $c.Response.ContentType = $type
            $c.Response.OutputStream.Write($b, 0, $b.Length)
        } else { $c.Response.StatusCode = 404 }
    } catch { "$_" } finally { $c.Response.Close() }
}
