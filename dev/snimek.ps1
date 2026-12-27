# Creates web/data/*.json locally (same format as aktualizace.php).
# -OnlyOris downloads just the ORIS events, using the existing embarga.json.
param([switch]$OnlyOris)
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

# Outlines have hundreds of thousands of points, plain PowerShell would take minutes.
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text.RegularExpressions;
public static class Kml {
    static readonly Regex Ring = new Regex("<outerBoundaryIs>.*?<coordinates>(.*?)</coordinates>", RegexOptions.Singleline);
    static string Num(string s) {
        return Math.Round(double.Parse(s, CultureInfo.InvariantCulture), 5, MidpointRounding.AwayFromZero).ToString("0.0####", CultureInfo.InvariantCulture);
    }
    public static string Outline(string kml) {
        Match m = Ring.Match(kml ?? "");
        List<string> p = new List<string>();
        foreach (string t in m.Groups[1].Value.Split((char[])null, StringSplitOptions.RemoveEmptyEntries)) {
            string[] c = t.Split(',');
            if (c.Length >= 2 && c[0] != "" && c[1] != "") p.Add("[" + Num(c[0]) + "," + Num(c[1]) + "]");
        }
        if (p.Count < 3) return "[]";
        if (p[0] != p[p.Count - 1]) p.Add(p[0]);
        return "[" + string.Join(",", p) + "]";
    }
}
'@

$dir = Join-Path $PSScriptRoot '..\web\data'
New-Item -ItemType Directory -Force $dir | Out-Null
$dir = (Resolve-Path $dir).Path

function Get-Portal([string[]]$Cols, [string]$Where) {
    $wc = New-Object Net.WebClient
    $wc.Encoding = [Text.Encoding]::UTF8
    $wc.Headers.Add('Accept', 'application/json')
    $wc.Headers.Add('User-Agent', 'EmbargaBot/1.0')
    $q = (($Cols | ForEach-Object { "select%5B%5D=$_" }) -join '&') + '&where=' + [Uri]::EscapeDataString($Where)
    $r = $wc.DownloadString("https://mapy.ceskyorientak.cz/api/select?$q") | ConvertFrom-Json
    if ($r.status -ne 'success') { throw 'Unexpected response' }
    $r.data
}
function Format-Text($Value) { ConvertTo-Json "$Value".Trim() }
function Save-Data([string]$File, [string]$Key, [string[]]$Items) {
    $json = '{"aktualizovano":"' + [DateTime]::UtcNow.ToString('yyyy-MM-ddTHH:mm:ssZ') + '","pocet":' + $Items.Count + ',"' + $Key + '":[' + ($Items -join ',') + ']}'
    [IO.File]::WriteAllText((Join-Path $dir $File), $json, (New-Object Text.UTF8Encoding $false))
    "${File}: $($Items.Count) items, $([Math]::Round($json.Length / 1KB)) kB"
}

function Save-Events {
    $embargoes = ([IO.File]::ReadAllText((Join-Path $dir 'embarga.json')) | ConvertFrom-Json).embarga
    $years = $embargoes | Where-Object do | ForEach-Object { $_.do.Substring(0, 4) } | Sort-Object -Unique -Descending
    foreach ($y in $years) {
        $wc = New-Object Net.WebClient
        $wc.Encoding = [Text.Encoding]::UTF8
        $wc.Headers.Add('User-Agent', 'EmbargaBot/1.0')
        $r = $wc.DownloadString("https://oris.ceskyorientak.cz/API/?format=json&method=getEventList&all=1&datefrom=$y-01-01&dateto=$y-12-31&level=1,2,3,7,8,9,10,12,14,16,17") | ConvertFrom-Json
        if ($r.Status -ne 'OK') { throw 'Unexpected ORIS response' }
        $events = foreach ($e in $r.Data.PSObject.Properties.Value) {
            $clubs = (@($e.Org1.Abbr, $e.Org2.Abbr) | Where-Object { $_ } | ForEach-Object { Format-Text $_ }) -join ','
            '{"id":' + $e.ID + ',"nazev":' + (Format-Text $e.Name) + ',"datum":"' + $e.Date + '","kluby":[' + $clubs + '],"sport":' + [int]$e.Sport.ID +
                ',"zruseno":' + $(if ($e.Cancelled -eq '1') { 'true' } else { 'false' }) + '}'
        }
        Save-Data "zavody-$y.json" 'zavody' $events
    }
}
if ($OnlyOris) { Save-Events; return }

$items = foreach ($e in Get-Portal ('id','title','patron','map_sport','embargo_until','shape_kml') 'has_embargo = true') {
    $until = 'null'
    if ($e.embargo_until -match '^(?!1970)\d{4}-\d\d-\d\d') { $until = '"' + $Matches[0] + '"' }
    '{"id":' + $e.id + ',"nazev":' + (Format-Text $e.title) + ',"klub":' + (Format-Text $e.patron) + ',"sport":' + (Format-Text $e.map_sport) +
        ',"do":' + $until + ',"obrys":' + [Kml]::Outline($e.shape_kml) + '}'
}
Save-Data 'embarga.json' 'embarga' $items

$public = "state IN ('archived', 'saved_without_filing', 'approved', 'completed', 'finalized', 'final_change_requested')"
$cols = 'id','title','patron','year','scale','map_sport','has_jpg','preview_identifier','shape_kml'
foreach ($p in @('2020',2020,9999), @('2015',2015,2019), @('2010',2010,2014), @('2000',2000,2009), @('1990',1990,1999), @('1980',1980,1989), @('1950',0,1979)) {
    $items = foreach ($e in Get-Portal $cols "$public AND year >= $($p[1]) AND year <= $($p[2])") {
        $preview = 'null'
        if ($e.has_jpg -and $e.preview_identifier -match '^[1-9]\d*[A-Za-z]?$') { $preview = '"' + $e.preview_identifier + '"' }
        '{"id":' + $e.id + ',"nazev":' + (Format-Text $e.title) + ',"klub":' + (Format-Text $e.patron) + ',"sport":' + (Format-Text $e.map_sport) +
            ',"rok":' + $e.year + ',"meritko":' + [int]$e.scale + ',"nahled":' + $preview + ',"obrys":' + [Kml]::Outline($e.shape_kml) + '}'
    }
    Save-Data "archiv-$($p[0]).json" 'mapy' $items
}
Save-Events
