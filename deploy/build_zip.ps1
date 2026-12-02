$root = Split-Path $PSScriptRoot -Parent
$zipPath = "$PSScriptRoot\rastor-v5.5.4.zip"

if (Test-Path $zipPath) { Remove-Item $zipPath -Force }

Add-Type -Assembly System.IO.Compression
Add-Type -Assembly System.IO.Compression.FileSystem

$zip = [IO.Compression.ZipFile]::Open($zipPath, 'Create')

function Add-FileToZip($filePath, $entryName) {
    $entryName = $entryName -replace '\\', '/'
    [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $filePath, $entryName, [IO.Compression.CompressionLevel]::Optimal) | Out-Null
}

# .htaccess root
Add-FileToZip "$root\.htaccess" ".htaccess"

# .env de producao (gerado em deploy/.env.production, vira .env no zip)
$envProd = "$PSScriptRoot\.env.production"
if (Test-Path $envProd) {
    Add-FileToZip $envProd ".env"
    Write-Host "Incluido: .env (com credenciais de producao cifradas)"
} else {
    Write-Host "AVISO: deploy/.env.production nao encontrado. ZIP saira sem .env."
}

# README de deploy na raiz do zip
$readme = "$PSScriptRoot\README_DEPLOY.txt"
if (Test-Path $readme) {
    Add-FileToZip $readme "README_DEPLOY.txt"
}

# api/ (excluding storage/)
Get-ChildItem "$root\api" -Recurse -File | Where-Object { $_.FullName -notmatch 'storage' } | ForEach-Object {
    $rel = $_.FullName.Substring("$root\".Length)
    Add-FileToZip $_.FullName $rel
}

# public/
Get-ChildItem "$root\public" -Recurse -File | ForEach-Object {
    $rel = $_.FullName.Substring("$root\".Length)
    Add-FileToZip $_.FullName $rel
}

$zip.Dispose()

$info = Get-Item $zipPath
Write-Host "ZIP criado: $($info.Name) ($([math]::Round($info.Length/1024))KB)"

# Verify forward slashes
$verify = [IO.Compression.ZipFile]::OpenRead($zipPath)
$backslash = $verify.Entries | Where-Object { $_.FullName -match '\\' }
if ($backslash.Count -eq 0) {
    Write-Host "OK: todos os paths usam forward slashes"
} else {
    Write-Host "ERRO: $($backslash.Count) paths com backslash"
}
Write-Host "Total: $($verify.Entries.Count) arquivos"
$verify.Dispose()
