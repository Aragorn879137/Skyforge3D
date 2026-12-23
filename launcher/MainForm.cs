using System;
using System.Drawing;
using System.IO;
using System.Text.Json;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Skyforge3D.Launcher;

public sealed class MainForm : Form
{
    private const string VirtualHostName = "skyforge.local";

    private readonly WebView2 _webView;
    private readonly string _saveFilePath;

    private bool _isFullscreen;
    private FormBorderStyle _savedBorderStyle = FormBorderStyle.Sizable;
    private FormWindowState _savedWindowState = FormWindowState.Normal;
    private Rectangle _savedBounds;

    public MainForm()
    {
        Text = "Skyforge3D";
        BackColor = Color.FromArgb(43, 125, 233);
        StartPosition = FormStartPosition.CenterScreen;
        MinimumSize = new Size(960, 540);
        ClientSize = new Size(1280, 720);
        KeyPreview = true;

        var appDataDir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
            "Skyforge3D"
        );
        Directory.CreateDirectory(appDataDir);
        _saveFilePath = Path.Combine(appDataDir, "save.json");

        _webView = new WebView2
        {
            Dock = DockStyle.Fill,
            DefaultBackgroundColor = Color.FromArgb(43, 125, 233),
        };
        Controls.Add(_webView);

        Load += async (_, _) => await InitializeWebViewAsync();
    }

    private async Task InitializeWebViewAsync()
    {
        try
        {
            var wwwPath = ResolveGameDistDirectory();
            if (wwwPath is null)
            {
                MessageBox.Show(
                    "Could not locate bundled Skyforge3D game files (www/index.html).\nRun build.ps1 to bundle the game.",
                    "Skyforge3D",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                Close();
                return;
            }

            var userDataDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "Skyforge3D",
                "WebView2"
            );
            Directory.CreateDirectory(userDataDir);

            var envOptions = new CoreWebView2EnvironmentOptions
            {
                AdditionalBrowserArguments = "--autoplay-policy=no-user-gesture-required",
            };
            var environment = await CoreWebView2Environment.CreateAsync(null, userDataDir, envOptions);
            await _webView.EnsureCoreWebView2Async(environment);

            var core = _webView.CoreWebView2;
            var settings = core.Settings;
            settings.IsWebMessageEnabled = true;
            settings.IsScriptEnabled = true;
            settings.AreHostObjectsAllowed = false;
            settings.IsPinchZoomEnabled = false;
            settings.IsSwipeNavigationEnabled = false;
            settings.IsStatusBarEnabled = false;
            settings.IsZoomControlEnabled = false;

#if !DEBUG
            settings.AreDevToolsEnabled = false;
            settings.AreDefaultContextMenusEnabled = false;
            settings.AreBrowserAcceleratorKeysEnabled = false;
#endif

            core.SetVirtualHostNameToFolderMapping(
                VirtualHostName,
                wwwPath,
                CoreWebView2HostResourceAccessKind.Allow
            );

            core.WebMessageReceived += OnWebMessageReceived;
            _webView.CoreWebView2.NewWindowRequested += (_, args) => { args.Handled = true; };

            _webView.KeyDown += (_, e) =>
            {
                if (e.KeyCode == Keys.F11 || (e.Alt && e.KeyCode == Keys.Enter))
                {
                    e.Handled = true;
                    e.SuppressKeyPress = true;
                    ToggleFullscreen();
                }
            };

            core.Navigate($"https://{VirtualHostName}/index.html");
        }
        catch (WebView2RuntimeNotFoundException)
        {
            MessageBox.Show(
                "Microsoft Edge WebView2 Runtime is required to run Skyforge3D.\nPlease install the Evergreen WebView2 Runtime from Microsoft and relaunch.",
                "Skyforge3D — Missing WebView2 Runtime",
                MessageBoxButtons.OK,
                MessageBoxIcon.Warning
            );
            Close();
        }
        catch (Exception ex)
        {
            MessageBox.Show(
                $"Failed to initialize Skyforge3D:\n{ex.Message}",
                "Skyforge3D Error",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error
            );
            Close();
        }
    }

    protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
    {
        if (keyData == Keys.F11 || keyData == (Keys.Alt | Keys.Enter))
        {
            ToggleFullscreen();
            return true;
        }
        return base.ProcessCmdKey(ref msg, keyData);
    }

    private void ToggleFullscreen()
    {
        SetFullscreen(!_isFullscreen);
    }

    private void SetFullscreen(bool enable)
    {
        if (_isFullscreen == enable) return;
        _isFullscreen = enable;

        SuspendLayout();
        if (enable)
        {
            _savedWindowState = WindowState;
            _savedBorderStyle = FormBorderStyle;
            _savedBounds = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;

            FormBorderStyle = FormBorderStyle.None;
            WindowState = FormWindowState.Normal;
            var screen = Screen.FromControl(this);
            Bounds = screen.Bounds;
            TopMost = false;
        }
        else
        {
            FormBorderStyle = _savedBorderStyle;
            Bounds = _savedBounds;
            WindowState = _savedWindowState;
        }
        ResumeLayout(true);

        PostFullscreenState();
    }

    private void PostFullscreenState()
    {
        if (_webView.CoreWebView2 is null) return;
        var payload = JsonSerializer.Serialize(new { type = "fullscreenState", value = _isFullscreen });
        _webView.CoreWebView2.PostWebMessageAsJson(payload);
    }

    private void OnWebMessageReceived(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        try
        {
            using var doc = JsonDocument.Parse(e.WebMessageAsJson);
            if (!doc.RootElement.TryGetProperty("type", out var typeProp)) return;
            var msgType = typeProp.GetString();

            switch (msgType)
            {
                case "quit":
                    BeginInvoke(new Action(Close));
                    break;

                case "setFullscreen":
                    if (doc.RootElement.TryGetProperty("value", out var valProp) &&
                        (valProp.ValueKind == JsonValueKind.True || valProp.ValueKind == JsonValueKind.False))
                    {
                        var target = valProp.GetBoolean();
                        BeginInvoke(new Action(() => SetFullscreen(target)));
                    }
                    break;

                case "getFullscreen":
                    BeginInvoke(new Action(PostFullscreenState));
                    break;

                case "loadSave":
                    HandleLoadSave();
                    break;

                case "writeSave":
                    if (doc.RootElement.TryGetProperty("data", out var dataProp))
                    {
                        HandleWriteSave(dataProp.GetRawText());
                    }
                    break;
            }
        }
        catch
        {
            // Ignore malformed messages from web context
        }
    }

    private void HandleLoadSave()
    {
        if (_webView.CoreWebView2 is null) return;
        if (!File.Exists(_saveFilePath)) return;

        try
        {
            var rawJson = File.ReadAllText(_saveFilePath);
            using var parsed = JsonDocument.Parse(rawJson);
            var envelope = $"{{\"type\":\"saveLoaded\",\"data\":{parsed.RootElement.GetRawText()}}}";
            BeginInvoke(new Action(() => _webView.CoreWebView2?.PostWebMessageAsJson(envelope)));
        }
        catch
        {
            // If save file is corrupted, let the game fall back cleanly to default state
        }
    }

    private void HandleWriteSave(string rawJson)
    {
        try
        {
            var dir = Path.GetDirectoryName(_saveFilePath);
            if (!string.IsNullOrEmpty(dir))
            {
                Directory.CreateDirectory(dir);
            }

            // Format cleanly and write atomically via temp file + replace
            using var parsed = JsonDocument.Parse(rawJson);
            var formatted = JsonSerializer.Serialize(
                parsed.RootElement,
                new JsonSerializerOptions { WriteIndented = true }
            );
            var tmpPath = _saveFilePath + ".tmp";
            File.WriteAllText(tmpPath, formatted);
            File.Move(tmpPath, _saveFilePath, overwrite: true);
        }
        catch
        {
            // Non-fatal I/O error
        }
    }

    private static string? ResolveGameDistDirectory()
    {
        var baseDir = AppContext.BaseDirectory;
        var candidates = new[]
        {
            Path.Combine(baseDir, "www"),
            Path.Combine(baseDir, "dist"),
            Path.GetFullPath(Path.Combine(baseDir, "..", "..", "..", "..", "game", "dist")),
        };

        foreach (var dir in candidates)
        {
            if (File.Exists(Path.Combine(dir, "index.html")))
            {
                return dir;
            }
        }
        return null;
    }
}
