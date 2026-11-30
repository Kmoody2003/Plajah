# Opens every document Tela exported (probe.ts writes them to <dir>\out) in Microsoft Word and
# reports what Word sees. A file Word cannot open, or opens only after "repair", is a failure.
# Usage: powershell -File scripts/tela/formats/verifyWithWord.ps1 -Dir D:\plajah-tmp\tela-formats\out
param([string]$Dir = 'D:\plajah-tmp\tela-formats\out', [string]$Filter = '*')
$ErrorActionPreference = 'Stop'
$word = New-Object -ComObject Word.Application
$word.Visible = $false
$word.DisplayAlerts = 0
$fail = 0
try {
  foreach ($f in Get-ChildItem $Dir -File -Filter $Filter | Where-Object { $_.Extension -in '.docx', '.rtf', '.odt', '.html' }) {
    try {
      # Open(FileName, ConfirmConversions, ReadOnly, AddToRecentFiles, PasswordDocument, PasswordTemplate,
      #      Revert, WritePasswordDocument, WritePasswordTemplate, Format, Encoding, Visible, OpenAndRepair, ..., NoEncodingDialog)
      $d = $word.Documents.Open($f.FullName, $false, $true, $false, '', '', $false, '', '', 0, [Type]::Missing, $false, $false, [Type]::Missing, $true)
      $text = $d.Content.Text -replace '\s+', ' '
      $info = '{0,-28} OK  paras={1,-3} tables={2} pics={3} notes={4} comments={5} sections={6} | {7}' -f $f.Name, $d.Paragraphs.Count, $d.Tables.Count, $d.InlineShapes.Count, $d.Footnotes.Count, $d.Comments.Count, $d.Sections.Count, $text.Substring(0, [Math]::Min(70, $text.Length))
      Write-Output $info
      $d.Close(0)
    } catch {
      $fail++
      Write-Output ('{0,-28} FAIL {1}' -f $f.Name, $_.Exception.Message)
    }
  }
} finally {
  $word.Quit()
  [System.Runtime.InteropServices.Marshal]::ReleaseComObject($word) | Out-Null
}
Write-Output "failures: $fail"
