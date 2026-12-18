Add-Type -AssemblyName System.Drawing
$outDir = Join-Path $PSScriptRoot 'assets'
[System.IO.Directory]::CreateDirectory($outDir) | Out-Null
$canvas = [System.Drawing.Bitmap]::new(512,512)
$g = [System.Drawing.Graphics]::FromImage($canvas)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.Clear([System.Drawing.Color]::Transparent)
$shape = [System.Drawing.Drawing2D.GraphicsPath]::new()
$shape.AddArc(16,16,120,120,180,90)
$shape.AddArc(376,16,120,120,270,90)
$shape.AddArc(376,376,120,120,0,90)
$shape.AddArc(16,376,120,120,90,90)
$shape.CloseFigure()
$bg = [System.Drawing.Drawing2D.LinearGradientBrush]::new([System.Drawing.Point]::new(0,0),[System.Drawing.Point]::new(512,512),[System.Drawing.Color]::FromArgb(39,45,32),[System.Drawing.Color]::FromArgb(10,13,9))
$g.FillPath($bg,$shape)
$rim = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(75,87,61),3)
$g.DrawPath($rim,$shape)
$lime = [System.Drawing.Color]::FromArgb(198,247,74)
$pen = [System.Drawing.Pen]::new($lime,22)
$pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
$pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
$pen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
# Single bold truck silhouette remains readable at taskbar sizes.
$points = [System.Drawing.Point[]]@([System.Drawing.Point]::new(107,321),[System.Drawing.Point]::new(107,153),[System.Drawing.Point]::new(290,153),[System.Drawing.Point]::new(290,321))
$g.DrawLines($pen,$points)
$g.DrawLine($pen,290,208,352,208)
$g.DrawLine($pen,352,208,402,266)
$g.DrawLine($pen,402,266,402,321)
$g.DrawLine($pen,402,321,380,321)
$g.DrawLine($pen,192,321,315,321)
$g.DrawLine($pen,107,321,127,321)
$g.DrawLine($pen,328,237,328,273)
$g.DrawLine($pen,328,273,393,273)
$g.FillEllipse([System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(15,19,12)),127,293,64,64)
$g.FillEllipse([System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(15,19,12)),315,293,64,64)
$g.DrawEllipse($pen,135,301,48,48)
$g.DrawEllipse($pen,323,301,48,48)
$speed = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(245,248,238),13)
$speed.StartCap = $speed.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
$g.DrawLine($speed,76,209,167,209)
$g.DrawLine($speed,67,248,145,248)
$g.Dispose()
$canvas.Save((Join-Path $outDir 'LogisticsPro.png'),[System.Drawing.Imaging.ImageFormat]::Png)
$images = @()
foreach($size in @(16,24,32,48,64,128,256)) {
 $bmp=[System.Drawing.Bitmap]::new($size,$size)
 $gr=[System.Drawing.Graphics]::FromImage($bmp)
 $gr.InterpolationMode=[System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
 $gr.PixelOffsetMode=[System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
 $gr.DrawImage($canvas,0,0,$size,$size)
 $stream=[System.IO.MemoryStream]::new()
 $bmp.Save($stream,[System.Drawing.Imaging.ImageFormat]::Png)
 $images+=,@{Size=$size;Bytes=$stream.ToArray()}
 $stream.Dispose();$gr.Dispose();$bmp.Dispose()
}
$file=[System.IO.File]::Create((Join-Path $outDir 'LogisticsPro.ico'))
$writer=[System.IO.BinaryWriter]::new($file)
$writer.Write([uint16]0);$writer.Write([uint16]1);$writer.Write([uint16]$images.Count)
$offset=6+16*$images.Count
foreach($entry in $images){
 $dimension=if($entry.Size -eq 256){0}else{$entry.Size}
 $writer.Write([byte]$dimension);$writer.Write([byte]$dimension)
 $writer.Write([byte]0);$writer.Write([byte]0)
 $writer.Write([uint16]1);$writer.Write([uint16]32)
 $writer.Write([uint32]$entry.Bytes.Length);$writer.Write([uint32]$offset)
 $offset+=$entry.Bytes.Length
}
foreach($entry in $images){$writer.Write([byte[]]$entry.Bytes)}
$writer.Dispose();$canvas.Dispose()
Write-Output 'Created LogisticsPro.ico (7 sizes) and LogisticsPro.png.'
