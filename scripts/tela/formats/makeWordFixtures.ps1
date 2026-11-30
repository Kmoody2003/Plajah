# Builds real-world document fixtures with Microsoft Word (COM) for the Tela format tests.
# Usage: powershell -File scripts/tela/formats/makeWordFixtures.ps1 -Out D:\plajah-tmp\tela-formats
# Word writes every format itself (.docx .rtf .odt .htm .mht), so the tests read files exactly as
# people receive them.
param([string]$Out = 'D:\plajah-tmp\tela-formats')
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force $Out | Out-Null

# A small picture to embed.
Add-Type -AssemblyName System.Drawing
$png = Join-Path $Out 'pic.png'
$bmp = New-Object System.Drawing.Bitmap 120, 80
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.Clear([System.Drawing.Color]::FromArgb(107, 0, 153))
$g.FillEllipse([System.Drawing.Brushes]::Gold, 30, 10, 60, 60)
$g.Dispose(); $bmp.Save($png, [System.Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose()

$word = New-Object -ComObject Word.Application
$word.Visible = $false
$word.DisplayAlerts = 0
try {
  $doc = $word.Documents.Add()
  $sel = $word.Selection

  $sel.Style = $doc.Styles.Item(-63)   # Title
  $sel.TypeText('Tela Fixture Report'); $sel.TypeParagraph()
  $sel.Style = $doc.Styles.Item(-2)    # Heading 1
  $sel.TypeText('Introduction'); $sel.TypeParagraph()
  $sel.Style = $doc.Styles.Item(-1)    # Normal
  $sel.TypeText('This is ')
  $sel.Font.Bold = 1; $sel.TypeText('bold'); $sel.Font.Bold = 0
  $sel.TypeText(', ')
  $sel.Font.Italic = 1; $sel.TypeText('italic'); $sel.Font.Italic = 0
  $sel.TypeText(', ')
  $sel.Font.Underline = 1; $sel.TypeText('underlined'); $sel.Font.Underline = 0
  $sel.TypeText(' and ')
  $sel.Font.Color = 255; $sel.TypeText('red'); $sel.Font.Color = -16777216
  $sel.TypeText(' text with a link to ')
  $r = $sel.Range
  $doc.Hyperlinks.Add($r, 'https://plajah.com/', '', '', 'Plajah') | Out-Null
  $sel.TypeText(' and a footnote')
  $doc.Footnotes.Add($sel.Range, [Type]::Missing, 'The footnote text.') | Out-Null
  # Built from code points: Windows PowerShell 5 reads a BOM-less script as ANSI.
  $uni = '. Unicode: caf' + [char]0x00E9 + ' ' + [char]0x2014 + ' ' + [char]0x201C + 'quotes' + [char]0x201D + ' ' + [char]0x2713 + ' ' + [char]0x65E5 + [char]0x672C + [char]0x8A9E + '.'
  $sel.TypeText($uni)
  $sel.TypeParagraph()

  $sel.Style = $doc.Styles.Item(-3)    # Heading 2
  $sel.TypeText('Lists'); $sel.TypeParagraph()
  $sel.Style = $doc.Styles.Item(-49)   # List Bullet
  $sel.TypeText('First bullet'); $sel.TypeParagraph()
  $sel.TypeText('Second bullet'); $sel.TypeParagraph()
  $sel.Style = $doc.Styles.Item(-50)   # List Number
  $sel.TypeText('First number'); $sel.TypeParagraph()
  $sel.TypeText('Second number'); $sel.TypeParagraph()
  $sel.Style = $doc.Styles.Item(-1)
  $sel.TypeText('After the lists, a picture: ')
  $sel.InlineShapes.AddPicture($png) | Out-Null
  $sel.TypeParagraph()

  $sel.Style = $doc.Styles.Item(-3)
  $sel.TypeText('Table'); $sel.TypeParagraph()
  $sel.Style = $doc.Styles.Item(-1)
  $t = $doc.Tables.Add($sel.Range, 3, 3)
  $t.Borders.Enable = 1
  $t.Cell(1,1).Range.Text = 'Name'; $t.Cell(1,2).Range.Text = 'Role'; $t.Cell(1,3).Range.Text = 'Notes'
  $t.Cell(2,1).Range.Text = 'Ada'; $t.Cell(2,2).Range.Text = 'Engineer'; $t.Cell(2,3).Range.Text = 'Spans two rows'
  $t.Cell(3,1).Range.Text = 'Grace'; $t.Cell(3,2).Range.Text = 'Admiral'
  $t.Cell(1,1).Shading.BackgroundPatternColor = 14540253
  $t.Rows.Item(1).HeadingFormat = -1
  $t.Cell(2,3).Merge($t.Cell(3,3))
  $sel.EndKey(6) | Out-Null
  $sel.TypeParagraph()
  $sel.TypeText('Text after the table.')
  $sel.InsertBreak(7)                  # page break
  $sel.TypeText('Second page paragraph.')
  $sel.TypeParagraph()

  # Comment and a tracked insertion.
  $p = $doc.Paragraphs.Item(3).Range
  $doc.Comments.Add($p.Words.Item(1), 'A reviewer comment.') | Out-Null
  $doc.TrackRevisions = $true
  $sel.TypeText('Inserted with track changes.')
  $doc.TrackRevisions = $false
  $sel.TypeParagraph()

  # Landscape section.
  $sel.InsertBreak(2)                  # section break next page
  $sel.PageSetup.Orientation = 1
  $sel.TypeText('Landscape section text.')

  # Header with page number on section 1.
  $h = $doc.Sections.Item(1).Headers.Item(1)
  $h.Range.Text = 'Header text page '
  $h.Range.Fields.Add($h.Range.Characters.Last, 33) | Out-Null   # wdFieldPage

  $base = Join-Path $Out 'fixture'
  $doc.SaveAs2("$base.docx", 16)   # wdFormatXMLDocument
  $doc.SaveAs2("$base.rtf", 6)     # wdFormatRTF
  $doc.SaveAs2("$base.odt", 23)    # wdFormatOpenDocumentText
  $doc.SaveAs2("$base.htm", 10)    # wdFormatFilteredHTML
  $doc.SaveAs2("$base.mht", 9)     # wdFormatWebArchive
  $doc.SaveAs2("$base.txt", 2)     # wdFormatText
  $doc.Close(0)
  Write-Output "fixtures written to $Out"
} finally {
  $word.Quit()
  [System.Runtime.InteropServices.Marshal]::ReleaseComObject($word) | Out-Null
}
