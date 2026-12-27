# Creates web/data/embarga.json locally (same format as aktualizace.php).
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$cols = 'id','title','patron','year','map_sport','embargo_until','shape_kml'
$q = (($cols | ForEach-Object { "select%5B%5D=$_" }) -join '&') + '&where=' + [Uri]::EscapeDataString('has_embargo = true')
$wc = New-Object Net.WebClient
$wc.Encoding = [Text.Encoding]::UTF8
$wc.Headers.Add('Accept', 'application/json')
$wc.Headers.Add('User-Agent', 'EmbargaBot/1.0')
$r = $wc.DownloadString("https://mapy.ceskyorientak.cz/api/select?$q") | ConvertFrom-Json
if ($r.status -ne 'success') { throw 'Unexpected response' }
$inv = [Globalization.CultureInfo]::InvariantCulture
$items = foreach ($e in $r.data) {
    $pts = @()
    if ($e.shape_kml -match '(?s)<outerBoundaryIs>.*?<coordinates>\s*(\S.*?)</coordinates>') {
        $pts = @($Matches[1].Trim() -split '\s+' | ForEach-Object {
            $c = $_ -split ','
            '[' + [Math]::Round([double]::Parse($c[0], $inv), 5).ToString($inv) + ',' + [Math]::Round([double]::Parse($c[1], $inv), 5).ToString($inv) + ']'
        })
        if ($pts[0] -ne $pts[-1]) { $pts += $pts[0] }
    }
    $until = 'null'
    if ($e.embargo_until -match '^(?!1970)\d{4}-\d\d-\d\d') { $until = '"' + $Matches[0] + '"' }
    '{"id":' + $e.id + ',"nazev":' + (ConvertTo-Json "$($e.title)".Trim()) + ',"klub":' + (ConvertTo-Json "$($e.patron)".Trim()) +
        ',"sport":' + (ConvertTo-Json "$($e.map_sport)") + ',"do":' + $until + ',"obrys":[' + ($pts -join ',') + ']}'
}
$json = '{"aktualizovano":"' + [DateTime]::UtcNow.ToString('yyyy-MM-ddTHH:mm:ssZ') + '","embarga":[' + ($items -join ',') + ']}'
$dir = Join-Path $PSScriptRoot '..\web\data'
New-Item -ItemType Directory -Force $dir | Out-Null
[IO.File]::WriteAllText((Join-Path (Resolve-Path $dir) 'embarga.json'), $json, (New-Object Text.UTF8Encoding $false))
"Saved: $(@($items).Count) items, $([Math]::Round($json.Length/1KB)) kB"
