# Exports a Word, Excel or PowerPoint document to PDF through Microsoft Office automation.
# Port of File Converter's ConversionJob_Word/Excel/PowerPoint.cs
# (https://github.com/Th3Nekit/FileConverter, GPL-3.0), including its retry handling for
# "application is busy" COM errors (RPC_E_CALL_REJECTED, RPC_E_SERVERCALL_RETRYLATER, VBA busy).
# Exit codes: 0 ok, 2 Office application not installed, 1 other error.
param(
  [Parameter(Mandatory = $true)][ValidateSet('word', 'excel', 'powerpoint')][string]$App,
  [Parameter(Mandatory = $true)][string]$InputPath,
  [Parameter(Mandatory = $true)][string]$OutputPath
)
$ErrorActionPreference = 'Stop'

$RetryCount = 20
$RetryDelayMs = 250
$BusyCodes = @(0x80010001, 0x8001010A, 0x800AC472) | ForEach-Object { [int]$_ }

function Invoke-Office([scriptblock]$Operation) {
  for ($i = 0; ; $i++) {
    try { return & $Operation }
    catch [System.Runtime.InteropServices.COMException] {
      if ($i -ge $RetryCount -or $BusyCodes -notcontains $_.Exception.HResult) { throw }
      Start-Sleep -Milliseconds $RetryDelayMs
    }
  }
}

function Release($o) {
  if ($null -ne $o) { [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($o) }
}

$progId = @{ word = 'Word.Application'; excel = 'Excel.Application'; powerpoint = 'PowerPoint.Application' }[$App]
try { $application = New-Object -ComObject $progId }
catch { Write-Error "Microsoft $App is not installed."; exit 2 }

$document = $null
try {
  switch ($App) {
    'word' {
      $application.Visible = $false
      Invoke-Office { $application.DisplayAlerts = 0 } # wdAlertsNone
      # Documents.Open(FileName, ConfirmConversions, ReadOnly)
      $document = Invoke-Office { $application.Documents.Open($InputPath, $false, $true) }
      Invoke-Office { $document.Activate() }
      # ExportAsFixedFormat(path, wdExportFormatPDF=17, OpenAfterExport, wdExportOptimizeForPrint=0,
      #   wdExportAllDocument=0, From, To, wdExportDocumentContent=0, IncludeDocProps, KeepIRM,
      #   wdExportCreateHeadingBookmarks=1, DocStructureTags)
      Invoke-Office { $document.ExportAsFixedFormat($OutputPath, 17, $false, 0, 0, 1, 1, 0, $true, $true, 1, $true) }
      Invoke-Office { $document.Close(0) } # wdDoNotSaveChanges
    }
    'excel' {
      $application.Visible = $false
      $application.DisplayAlerts = $false
      # Workbooks.Open(FileName, UpdateLinks=0, ReadOnly)
      $document = Invoke-Office { $application.Workbooks.Open($InputPath, 0, $true) }
      Invoke-Office { $document.ExportAsFixedFormat(0, $OutputPath) } # xlTypePDF
      Invoke-Office { $document.Close($false) }
    }
    'powerpoint' {
      # Presentations.Open(FileName, ReadOnly=msoTrue, Untitled=msoFalse, WithWindow=msoFalse)
      $document = Invoke-Office { $application.Presentations.Open($InputPath, -1, 0, 0) }
      Invoke-Office { $document.SaveAs($OutputPath, 32) } # ppSaveAsPDF
      Invoke-Office { $document.Close() }
    }
  }
  exit 0
}
catch {
  Write-Error $_.Exception.Message
  exit 1
}
finally {
  try { Invoke-Office { $application.Quit() } } catch { }
  Release $document
  Release $application
  [GC]::Collect()
  [GC]::WaitForPendingFinalizers()
}
