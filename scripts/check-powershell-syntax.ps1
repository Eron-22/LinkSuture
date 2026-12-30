[CmdletBinding()]
param(
    [Parameter(Position = 0, ValueFromRemainingArguments = $true)]
    [string[]]$Path = @()
)

$ErrorActionPreference = 'Stop'
if (-not $Path -or $Path.Count -eq 0) {
    Write-Host 'PowerShell syntax OK: 0 file(s)'
    exit 0
}

$failed = $false
foreach ($file in $Path) {
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) {
        Write-Host "PowerShell syntax failed: file not found: $file"
        $failed = $true
        continue
    }
    $tokens = $null
    $errors = $null
    [void][System.Management.Automation.Language.Parser]::ParseFile((Resolve-Path -LiteralPath $file).Path, [ref]$tokens, [ref]$errors)
    if ($errors -and $errors.Count -gt 0) {
        $failed = $true
        foreach ($parseError in $errors) {
            Write-Host ("PowerShell syntax failed: {0}:{1}: {2}" -f $file, $parseError.Extent.StartLineNumber, $parseError.Message)
        }
    }
}
if ($failed) {
    exit 1
}
Write-Host ("PowerShell syntax OK: {0} file(s)" -f $Path.Count)
exit 0
