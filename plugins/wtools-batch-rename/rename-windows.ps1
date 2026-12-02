$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

function ConvertTo-NativePath([string] $Path) {
    if ($Path.StartsWith('\\?\')) { return $Path }
    if ($Path.StartsWith('\\')) { return '\\?\UNC\' + $Path.Substring(2) }
    return '\\?\' + $Path
}

function Move-WithoutReplace($Record, [string] $From, [string] $To) {
    $From = ConvertTo-NativePath $From
    $To = ConvertTo-NativePath $To
    if ($Record.directory) {
        [System.IO.Directory]::Move($From, $To)
    } else {
        [System.IO.File]::Move($From, $To)
    }
}

$records = ConvertFrom-Json -InputObject ([Console]::In.ReadToEnd())
foreach ($record in $records) {
    $record | Add-Member -NotePropertyName current -NotePropertyValue $record.from
}

try {
    foreach ($record in $records) {
        Move-WithoutReplace $record $record.from $record.temporary
        $record.current = $record.temporary
    }
    foreach ($record in $records) {
        Move-WithoutReplace $record $record.temporary $record.to
        $record.current = $record.to
    }
    @{ ok = $true } | ConvertTo-Json -Compress
} catch {
    $failure = $_.Exception.Message
    # Free the original names before restoring them, including swaps and cycles.
    foreach ($record in $records) {
        if ($record.current -ceq $record.to) {
            try {
                Move-WithoutReplace $record $record.to $record.temporary
                $record.current = $record.temporary
            } catch {
                # Leave the current path in the result for recovery.
            }
        }
    }
    foreach ($record in $records) {
        if ($record.current -ceq $record.temporary) {
            try {
                Move-WithoutReplace $record $record.temporary $record.from
                $record.current = $record.from
            } catch {
                # Leave the current path in the result for recovery.
            }
        }
    }
    $remaining = @($records | Where-Object { $_.current -cne $_.from } |
        ForEach-Object { @{ original = $_.from; current = $_.current } })
    @{ ok = $false; error = $failure; remaining = $remaining } | ConvertTo-Json -Compress -Depth 4
}
