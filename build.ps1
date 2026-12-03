# Build script for the MediaMonkey plugins in this solution (Windows PowerShell 5.1 compatible).
#   .\build.ps1                  -> Arnaud.GeniusLyrics.v<version>.mmip (default)
#   .\build.ps1 -Plugin MusicRecap -> Arnaud.MusicRecap.v<version>.mmip

param(
	[ValidateSet('GeniusLyrics', 'MusicRecap')]
	[string]$Plugin = 'GeniusLyrics'
)

# Per-plugin settings. Items are relative to the plugin folder and are packaged
# only if they exist (files go to the zip root, folders keep their name).
$plugins = @{
	GeniusLyrics = @{
		Folder       = "Arnaud.MediaMonkeyPlugin.GeniusLyrics"
		OutputPrefix = "Arnaud.GeniusLyrics"
		Items        = @("helpers", "info.json")
	}
	MusicRecap   = @{
		Folder       = "Arnaud.MediaMonkeyPlugin.MusicRecap"
		OutputPrefix = "Arnaud.MusicRecap"
		Items        = @("info.json", "actions_add.js", "uninstall.js", "helpers", "dialogs", "skin")
	}
}

$config = $plugins[$Plugin]
$pluginDir = Join-Path $PSScriptRoot $config.Folder
$infoJsonPath = Join-Path $pluginDir "info.json"

if (-not (Test-Path $infoJsonPath -PathType Leaf)) {
	Write-Error "info.json not found: $infoJsonPath"
	exit 1
}

# Read version from info.json
$info = Get-Content $infoJsonPath -Raw | ConvertFrom-Json
$version = $info.version

$outputFileName = "$($config.OutputPrefix).v$version.mmip"
$outputPath = Join-Path $PSScriptRoot $outputFileName

# Items to include in the package (contents of the plugin folder, not the folder itself)
$itemsToZip = @($config.Items | ForEach-Object { Join-Path $pluginDir $_ })

# Remove existing output file if it exists
if (Test-Path $outputPath) {
	Remove-Item $outputPath -Force
}

# Create a temporary zip file, then rename to .mmip
$tempZip = [System.IO.Path]::ChangeExtension($outputPath, ".zip")

if (Test-Path $tempZip) {
	Remove-Item $tempZip -Force
}

Add-Type -AssemblyName System.IO.Compression.FileSystem

$zip = [System.IO.Compression.ZipFile]::Open($tempZip, 'Create')

foreach ($item in $itemsToZip) {
	if (Test-Path $item -PathType Leaf) {
		# It's a file - add directly to root of zip
		$entryName = Split-Path $item -Leaf
		[System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $item, $entryName) | Out-Null
	} elseif (Test-Path $item -PathType Container) {
		# It's a folder - add all files recursively
		$folderName = Split-Path $item -Leaf
		$files = Get-ChildItem $item -Recurse -File
		foreach ($file in $files) {
			$relativePath = $file.FullName.Substring($item.Length).TrimStart('\', '/')
			$entryName = "$folderName/$relativePath".Replace('\', '/')
			[System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $file.FullName, $entryName) | Out-Null
		}
	}
}

$zip.Dispose()

# Rename .zip to .mmip
Rename-Item $tempZip $outputPath

Write-Host "Build complete: $outputFileName"
