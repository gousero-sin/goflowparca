// LeagueParça screen reader: reads the text of the augment cards (ARAM: Desordem) off the game's
// window, so the app can rate the three options the moment they are offered. It copies a band of the
// screen where the game window is and runs Windows' own text recognition (Windows.Media.Ocr) on it:
// nothing is injected into the game, no game memory is read, and the image never leaves this process.
//
// Protocol, one line each way: "scan <half width> <top> <height>" answers with the lines of text found
// in a band centred on the game window (half width and height in window heights, since the game's
// interface scales with the height; top as a share of it), as JSON: {"width":1920,"height":1080,"lines":[{"text":"…","x":0,"y":0,"w":0,"h":0}]}
// (pixels of the game window), or {"error":"…"} — "window" when the game has no window on screen,
// "covered" when another window is in front of it (nothing is copied then).
// "file <path> <half width> <top> <height>" does the same on an image file (tests and calibration). "ready" is printed once
// the recognizer is loaded. It quits when LeagueParça closes its stdin.
// Built by scripts/build.mjs with the C# 5 compiler that ships with Windows (.NET Framework 4).
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Windows.Foundation;
using Windows.Graphics.Imaging;
using Windows.Media.Ocr;
using Windows.Storage.Streams;

static class ParcaEyes
{
    const string GameTitle = "League of Legends (TM) Client";
    // Card titles are about 2% of the window's height: the band is enlarged until they are this tall.
    const double TitleShare = 0.02, TitlePixels = 34;

    [StructLayout(LayoutKind.Sequential)]
    struct Rect { public int Left, Top, Right, Bottom; }

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern IntPtr FindWindow(string windowClass, string title);

    [DllImport("user32.dll")]
    static extern bool GetWindowRect(IntPtr window, out Rect rect);

    [DllImport("user32.dll")]
    static extern bool IsIconic(IntPtr window);

    [DllImport("user32.dll")]
    static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    static extern bool SetProcessDPIAware();

    static OcrEngine engine;

    static int Main()
    {
        SetProcessDPIAware(); // Window rectangles and screen copies in physical pixels.
        Console.OutputEncoding = new UTF8Encoding(false);
        Console.InputEncoding = new UTF8Encoding(false);
        engine = OcrEngine.TryCreateFromUserProfileLanguages();
        if (engine == null)
        {
            foreach (var language in OcrEngine.AvailableRecognizerLanguages) { engine = OcrEngine.TryCreateFromLanguage(language); if (engine != null) break; }
        }
        if (engine == null) { Report("{\"error\":\"ocr\"}"); return 1; }
        Report("ready");
        string line;
        while ((line = Console.In.ReadLine()) != null)
        {
            try { Report(Answer(line.Trim())); }
            catch (Exception error) { Report("{\"error\":" + Quote(error.GetType().Name) + "}"); }
        }
        return 0;
    }

    static string Answer(string line)
    {
        if (line.StartsWith("scan ", StringComparison.Ordinal))
        {
            double[] band = Numbers(line.Substring(5).Split(' '), 0);
            Rectangle area;
            using (Bitmap part = Capture(band, out area)) return part == null ? "{\"error\":\"" + missing + "\"}" : Read(part, area, lastWidth, lastHeight);
        }
        if (line.StartsWith("file ", StringComparison.Ordinal))
        {
            // The path may have spaces: the four numbers are the last four words.
            string[] words = line.Substring(5).Split(' ');
            if (words.Length < 4) return "{\"error\":\"arguments\"}";
            double[] band = Numbers(words, words.Length - 3);
            string path = string.Join(" ", words, 0, words.Length - 3);
            using (var image = new Bitmap(path))
            {
                Rectangle area = Area(band, image.Width, image.Height);
                using (Bitmap part = image.Clone(area, PixelFormat.Format32bppArgb)) return Read(part, area, image.Width, image.Height);
            }
        }
        return "{\"error\":\"command\"}";
    }

    static double[] Numbers(string[] words, int from)
    {
        var numbers = new double[3];
        for (int index = 0; index < 3; index++) numbers[index] = double.Parse(words[from + index], CultureInfo.InvariantCulture);
        return numbers;
    }

    /** The band in the window's pixels: centred, `band[0]` window heights to each side, from `band[1]` down for `band[2]` of the height. */
    static Rectangle Area(double[] band, int width, int height)
    {
        int left = Math.Max(0, (int)Math.Round(width / 2.0 - band[0] * height)), right = Math.Min(width, (int)Math.Round(width / 2.0 + band[0] * height));
        int top = Math.Max(0, Math.Min(height - 1, (int)Math.Round(band[1] * height))), bottom = Math.Min(height, (int)Math.Round((band[1] + band[2]) * height));
        return new Rectangle(left, top, Math.Max(1, right - left), Math.Max(1, bottom - top));
    }

    static int lastWidth, lastHeight;
    static string missing = "window";

    /** The band of the game window, copied from the screen; null when the window is not there ("window") or not in front ("covered"). */
    static Bitmap Capture(double[] band, out Rectangle area)
    {
        area = Rectangle.Empty;
        IntPtr window = FindWindow(null, GameTitle);
        Rect rect;
        missing = "window";
        if (window == IntPtr.Zero || IsIconic(window) || !GetWindowRect(window, out rect)) return null;
        lastWidth = rect.Right - rect.Left;
        lastHeight = rect.Bottom - rect.Top;
        if (lastWidth < 320 || lastHeight < 240) return null;
        area = Area(band, lastWidth, lastHeight);
        // Another window in front: what is on screen there may not be the game, and is not ours to read.
        if (GetForegroundWindow() != window) { missing = "covered"; return null; }
        var bitmap = new Bitmap(area.Width, area.Height, PixelFormat.Format32bppArgb);
        using (Graphics graphics = Graphics.FromImage(bitmap)) graphics.CopyFromScreen(rect.Left + area.Left, rect.Top + area.Top, 0, 0, bitmap.Size);
        return bitmap;
    }

    /** Recognizes the band and reports each line in the game window's own pixels. */
    static string Read(Bitmap part, Rectangle area, int windowWidth, int windowHeight)
    {
        double scale = Math.Max(1, Math.Min(3, TitlePixels / (windowHeight * TitleShare)));
        double limit = OcrEngine.MaxImageDimension - 1;
        scale = Math.Min(scale, Math.Min(limit / part.Width, limit / part.Height));
        var lines = new List<string>();
        using (Bitmap enlarged = Enlarge(part, scale))
        using (SoftwareBitmap pixels = Pixels(enlarged))
        {
            IAsyncOperation<OcrResult> recognition = engine.RecognizeAsync(pixels);
            while (recognition.Status == AsyncStatus.Started) Thread.Sleep(2);
            OcrResult result = recognition.GetResults();
            double left = area.Left, top = area.Top;
            foreach (OcrLine line in result.Lines)
            {
                double x0 = double.MaxValue, y0 = double.MaxValue, x1 = 0, y1 = 0;
                foreach (OcrWord word in line.Words)
                {
                    x0 = Math.Min(x0, word.BoundingRect.X); y0 = Math.Min(y0, word.BoundingRect.Y);
                    x1 = Math.Max(x1, word.BoundingRect.X + word.BoundingRect.Width); y1 = Math.Max(y1, word.BoundingRect.Y + word.BoundingRect.Height);
                }
                if (x1 <= x0) continue;
                lines.Add("{\"text\":" + Quote(line.Text) + ",\"x\":" + Number(left + x0 / scale) + ",\"y\":" + Number(top + y0 / scale)
                    + ",\"w\":" + Number((x1 - x0) / scale) + ",\"h\":" + Number((y1 - y0) / scale) + "}");
            }
        }
        return "{\"width\":" + windowWidth + ",\"height\":" + windowHeight + ",\"lines\":[" + string.Join(",", lines) + "]}";
    }

    /** The bitmap's pixels as the recognizer takes them (BGRA, as GDI+ keeps 32-bit images in memory). */
    static SoftwareBitmap Pixels(Bitmap bitmap)
    {
        BitmapData data = bitmap.LockBits(new Rectangle(0, 0, bitmap.Width, bitmap.Height), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
        try
        {
            var bytes = new byte[data.Stride * data.Height];
            Marshal.Copy(data.Scan0, bytes, 0, bytes.Length);
            using (var writer = new DataWriter())
            {
                writer.WriteBytes(bytes);
                return SoftwareBitmap.CreateCopyFromBuffer(writer.DetachBuffer(), BitmapPixelFormat.Bgra8, bitmap.Width, bitmap.Height, BitmapAlphaMode.Ignore);
            }
        }
        finally { bitmap.UnlockBits(data); }
    }

    static Bitmap Enlarge(Bitmap part, double scale)
    {
        if (scale <= 1.01) return (Bitmap)part.Clone();
        var enlarged = new Bitmap((int)Math.Round(part.Width * scale), (int)Math.Round(part.Height * scale), PixelFormat.Format32bppArgb);
        using (Graphics graphics = Graphics.FromImage(enlarged))
        {
            graphics.InterpolationMode = InterpolationMode.HighQualityBicubic;
            graphics.PixelOffsetMode = PixelOffsetMode.HighQuality;
            graphics.DrawImage(part, new Rectangle(0, 0, enlarged.Width, enlarged.Height), new Rectangle(0, 0, part.Width, part.Height), GraphicsUnit.Pixel);
        }
        return enlarged;
    }

    static string Number(double value) { return Math.Round(value).ToString(CultureInfo.InvariantCulture); }

    static string Quote(string text)
    {
        var quoted = new StringBuilder("\"");
        foreach (char letter in text)
        {
            if (letter == '"' || letter == '\\') quoted.Append('\\').Append(letter);
            else if (letter < ' ') quoted.Append(' ');
            else quoted.Append(letter);
        }
        return quoted.Append('"').ToString();
    }

    static void Report(string line)
    {
        Console.Out.WriteLine(line);
        Console.Out.Flush();
    }
}
