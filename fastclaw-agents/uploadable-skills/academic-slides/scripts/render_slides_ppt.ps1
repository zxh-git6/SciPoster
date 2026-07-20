param(
  [Parameter(Mandatory=$true)][string]$Package,
  [Parameter(Mandatory=$true)][string]$Output
)

$ErrorActionPreference = "Stop"
$pkg = Get-Content -Raw -Encoding UTF8 -LiteralPath $Package | ConvertFrom-Json

function HexToRgbInt([string]$hex) {
  $clean = $hex.TrimStart("#")
  $r = [Convert]::ToInt32($clean.Substring(0, 2), 16)
  $g = [Convert]::ToInt32($clean.Substring(2, 2), 16)
  $b = [Convert]::ToInt32($clean.Substring(4, 2), 16)
  return ($r + ($g * 256) + ($b * 65536))
}

function Add-Box([object]$slide, [double]$x, [double]$y, [double]$w, [double]$h, [string]$color) {
  $shape = $slide.Shapes.AddShape(1, $x, $y, $w, $h)
  $shape.Fill.ForeColor.RGB = HexToRgbInt $color
  $shape.Line.Visible = 0
  return $shape
}

function Add-Text([object]$slide, [string]$text, [double]$x, [double]$y, [double]$w, [double]$h, [int]$size, [string]$color, [bool]$bold=$false, [string]$font="Microsoft YaHei") {
  $shape = $slide.Shapes.AddTextbox(1, $x, $y, $w, $h)
  $shape.TextFrame.WordWrap = $true
  $shape.TextFrame.MarginLeft = 6
  $shape.TextFrame.MarginRight = 6
  $shape.TextFrame.MarginTop = 4
  $shape.TextFrame.MarginBottom = 4
  $shape.TextFrame.TextRange.Text = $text
  $shape.TextFrame.TextRange.Font.Name = $font
  $shape.TextFrame.TextRange.Font.Size = $size
  $shape.TextFrame.TextRange.Font.Bold = $bold
  $shape.TextFrame.TextRange.Font.Color.RGB = HexToRgbInt $color
  return $shape
}

$ppt = New-Object -ComObject PowerPoint.Application
$pres = $ppt.Presentations.Add()
$pres.PageSetup.SlideWidth = 1280
$pres.PageSetup.SlideHeight = 720

$themeBg = "F7FAFC"
$themeBlue = "163A63"
$themeAccent = "1E5AA8"
$themeText = "20354A"
$themeSoft = "EAF1F8"

for ($i = 0; $i -lt $pkg.slides.Count; $i++) {
  $slideInfo = $pkg.slides[$i]
  $slide = $pres.Slides.Add($i + 1, 12)
  $slide.Background.Fill.ForeColor.RGB = HexToRgbInt $themeBg

  Add-Box $slide 0 0 1280 28 $themeBlue | Out-Null
  Add-Text $slide $slideInfo.title 48 42 1160 60 28 $themeBlue $true | Out-Null
  Add-Text $slide $slideInfo.subtitle 48 92 700 34 18 $themeAccent $false | Out-Null

  Add-Box $slide 48 142 760 470 $themeSoft | Out-Null
  Add-Text $slide "Core Points" 68 156 200 30 20 $themeBlue $true | Out-Null

  $body = ($slideInfo.bullets | ForEach-Object { "• $($_)" }) -join "`r`n"
  if (-not $body) { $body = "• " + $slideInfo.figure_hint }
  Add-Text $slide $body 72 196 700 380 22 $themeText $false | Out-Null

  Add-Box $slide 838 142 394 470 "FFFFFF" | Out-Null
  Add-Text $slide "Figure Suggestion" 858 156 240 30 20 $themeBlue $true | Out-Null
  Add-Text $slide $slideInfo.figure_hint 858 208 340 120 22 $themeText $false | Out-Null
  Add-Box $slide 858 344 332 180 "DCE7F5" | Out-Null
  Add-Text $slide "Place the matching paper figure, workflow diagram, comparison chart, or result plot here." 878 374 300 90 18 $themeText $false | Out-Null

  Add-Text $slide "SciPoster / academic-slides" 48 644 300 22 12 "607D9B" $false | Out-Null
}

$pres.SaveAs($Output)
$pres.Close()
$ppt.Quit()
