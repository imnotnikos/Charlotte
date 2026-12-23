# Builds dist\Charlotte-Setup.exe, the installer. It holds the program and the licenses, and nothing from this PC.
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

# The licenses of all libraries, each text once.
$all = (cargo metadata --format-version 1 --locked --filter-platform x86_64-pc-windows-msvc | Out-String | ConvertFrom-Json).packages |
    Where-Object name -ne 'charlotte' | Sort-Object name, version
$texts = [ordered]@{}
$list = foreach ($p in $all) {
    "$($p.name) $($p.version), $($p.license), $($p.repository)"
    Get-ChildItem (Split-Path $p.manifest_path) -File | Where-Object Name -match '^(LICEN[SC]E|COPYING|NOTICE|UNLICENSE)' | ForEach-Object {
        $text = [IO.File]::ReadAllText($_.FullName).Replace("`r", '').Trim()
        if (!$texts.Contains($text)) { $texts[$text] = @() }
        $texts[$text] += $p.name
    }
}
$out = "Charlotte uses these libraries. The source code of each is at the address next to it.`n`n" + ($list -join "`n")
foreach ($text in $texts.Keys) { $out += "`n`n" + ('=' * 80) + "`n" + (($texts[$text] | Select-Object -Unique) -join ', ') + "`n`n$text" }
[IO.File]::WriteAllText("$PSScriptRoot\THIRD-PARTY.txt", $out + "`n")

# The C runtime goes inside, because not every PC has it. Folder names of this PC stay out.
$flags = '-Ctarget-feature=+crt-static', "--remap-path-prefix=$env:USERPROFILE=home", "--remap-path-prefix=$PSScriptRoot=charlotte"
$env:CARGO_ENCODED_RUSTFLAGS = $flags -join [char]0x1f
cargo build --release --locked --target-dir target\dist
if ($LASTEXITCODE) { throw 'The build failed.' }

$file = "$PSScriptRoot\target\dist\release\charlotte.exe"
$bytes = [IO.File]::ReadAllBytes($file)
foreach ($encoding in [Text.Encoding]::GetEncoding(28591), [Text.Encoding]::Unicode) {
    foreach ($private in $env:USERNAME, $env:USERPROFILE, $PSScriptRoot, $env:COMPUTERNAME) {
        if ($encoding.GetString($bytes).IndexOf($private, [StringComparison]::OrdinalIgnoreCase) -ge 0) { throw "The program contains '$private'." }
    }
}
New-Item -ItemType Directory -Force dist | Out-Null
Copy-Item $file dist\Charlotte-Setup.exe
Get-FileHash dist\Charlotte-Setup.exe | Format-List
