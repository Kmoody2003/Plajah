# Word fixture with the graphics Tela draws itself: a column chart, a pie chart, SmartArt and an
# EMF picture. Usage: powershell -File scripts/tela/formats/makeGraphicsFixture.ps1 -Out D:\plajah-tmp\tela-formats
param([string]$Out = 'D:\plajah-tmp\tela-formats')
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force $Out | Out-Null

# An EMF drawn with GDI+: shapes, a line, text.
Add-Type -AssemblyName System.Drawing
$emf = Join-Path $Out 'shapes.emf'
$bmp = New-Object System.Drawing.Bitmap 10, 10
$g0 = [System.Drawing.Graphics]::FromImage($bmp)
$hdc = $g0.GetHdc()
$mf = New-Object System.Drawing.Imaging.Metafile($emf, $hdc, (New-Object System.Drawing.RectangleF 0, 0, 300, 160), [System.Drawing.Imaging.MetafileFrameUnit]::Pixel, [System.Drawing.Imaging.EmfType]::EmfOnly)
$g0.ReleaseHdc($hdc); $g0.Dispose(); $bmp.Dispose()
$g = [System.Drawing.Graphics]::FromImage($mf)
$g.FillRectangle([System.Drawing.Brushes]::SteelBlue, 10, 10, 120, 80)
$g.FillEllipse([System.Drawing.Brushes]::Orange, 150, 20, 120, 100)
$g.DrawLine((New-Object System.Drawing.Pen ([System.Drawing.Color]::DarkGreen), 4), 10, 140, 290, 110)
$g.DrawString('EMF', (New-Object System.Drawing.Font 'Arial', 20), [System.Drawing.Brushes]::Black, 30, 35)
$g.Dispose(); $mf.Dispose()

$word = New-Object -ComObject Word.Application
$word.Visible = $false
$word.DisplayAlerts = 0
try {
  $doc = $word.Documents.Add()
  $sel = $word.Selection
  $sel.TypeText('Graphics fixture'); $sel.TypeParagraph()
  # Charts need Excel to insert (it can hang a hidden session): injectCharts.ts adds them and
  # resaveWithWord.ps1 lets Word rewrite them, so the chart XML is Word's own.
  $sel.TypeText('CHARTS_GO_HERE'); $sel.TypeParagraph()
  $sel.TypeText('SmartArt:'); $sel.TypeParagraph()
  $layout = $word.SmartArtLayouts.Item(1)
  $doc.InlineShapes.AddSmartArt($layout, $sel.Range) | Out-Null
  $sel.EndKey(6) | Out-Null; $sel.TypeParagraph()
  $sel.TypeText('EMF picture:'); $sel.TypeParagraph()
  $sel.InlineShapes.AddPicture($emf) | Out-Null
  $sel.TypeParagraph()
  $sel.TypeText('End.')
  $doc.SaveAs2((Join-Path $Out 'graphics-base.docx'), 16)
  $doc.Close(0)
  Write-Output "graphics fixture written to $Out"
} finally {
  $word.Quit()
  [System.Runtime.InteropServices.Marshal]::ReleaseComObject($word) | Out-Null
}
