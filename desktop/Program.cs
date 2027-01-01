using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Linq;
using System.Management;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

[assembly: System.Reflection.AssemblyTitle(XiangkouDesktop.LauncherForm.AppTitle)]
[assembly: System.Reflection.AssemblyVersion("3.0.0.0")]

namespace XiangkouDesktop
{
    internal static class NativeMethods
    {
        [DllImport("user32.dll")]
        public static extern bool SetProcessDPIAware();

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
        public static extern IntPtr CreateJobObject(IntPtr lpJobAttributes, string lpName);

        [DllImport("kernel32.dll")]
        public static extern bool SetInformationJobObject(
            IntPtr hJob, int infoType, IntPtr lpJobObjectInfo, uint cbJobObjectInfoLength);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern bool CloseHandle(IntPtr hObject);

        [DllImport("shell32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
        public static extern IntPtr CommandLineToArgvW(string commandLine, out int count);

        [DllImport("kernel32.dll")]
        public static extern IntPtr LocalFree(IntPtr memory);

        [StructLayout(LayoutKind.Sequential)]
        public struct JOBOBJECT_BASIC_LIMIT_INFORMATION
        {
            public long PerProcessUserTimeLimit;
            public long PerJobUserTimeLimit;
            public uint LimitFlags;
            public UIntPtr MinimumWorkingSetSize;
            public UIntPtr MaximumWorkingSetSize;
            public uint ActiveProcessLimit;
            public UIntPtr Affinity;
            public uint PriorityClass;
            public uint SchedulingClass;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct IO_COUNTERS
        {
            public ulong ReadOperationCount;
            public ulong WriteOperationCount;
            public ulong OtherOperationCount;
            public ulong ReadTransferCount;
            public ulong WriteTransferCount;
            public ulong OtherTransferCount;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION
        {
            public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation;
            public IO_COUNTERS IoInfo;
            public UIntPtr ProcessMemoryLimit;
            public UIntPtr JobMemoryLimit;
            public UIntPtr PeakProcessMemoryUsed;
            public UIntPtr PeakJobMemoryUsed;
        }

        public const int JobObjectExtendedLimitInformation = 9;
        public const uint JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x2000;
    }

    internal sealed class ChildProcessJob : IDisposable
    {
        private IntPtr _handle;

        public ChildProcessJob()
        {
            _handle = NativeMethods.CreateJobObject(IntPtr.Zero, null);
            if (_handle == IntPtr.Zero) return;

            var info = new NativeMethods.JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
            info.BasicLimitInformation.LimitFlags = NativeMethods.JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            int length = Marshal.SizeOf(typeof(NativeMethods.JOBOBJECT_EXTENDED_LIMIT_INFORMATION));
            IntPtr ptr = Marshal.AllocHGlobal(length);
            try
            {
                Marshal.StructureToPtr(info, ptr, false);
                NativeMethods.SetInformationJobObject(_handle, NativeMethods.JobObjectExtendedLimitInformation, ptr, (uint)length);
            }
            finally
            {
                Marshal.FreeHGlobal(ptr);
            }
        }

        public void AddProcess(Process process)
        {
            if (_handle != IntPtr.Zero && process != null && !process.HasExited)
            {
                try { NativeMethods.AssignProcessToJobObject(_handle, process.Handle); } catch { }
            }
        }

        public void Dispose()
        {
            if (_handle != IntPtr.Zero)
            {
                NativeMethods.CloseHandle(_handle);
                _handle = IntPtr.Zero;
            }
        }
    }

    internal static class Theme
    {
        public static readonly Color Paper = Color.FromArgb(247, 244, 238);       // #F7F4EE
        public static readonly Color PaperRaised = Color.FromArgb(251, 249, 244); // #FBF9F4
        public static readonly Color PaperSunken = Color.FromArgb(239, 234, 224); // #EFEAE0
        public static readonly Color Ink = Color.FromArgb(30, 28, 25);            // #1E1C19
        public static readonly Color Ink2 = Color.FromArgb(95, 90, 82);           // #5F5A52
        public static readonly Color Line = Color.FromArgb(226, 218, 204);        // #E2DACC
        public static readonly Color Cinnabar = Color.FromArgb(178, 58, 43);      // #B23A2B
        public static readonly Color CinnabarHover = Color.FromArgb(156, 48, 35);
        public static readonly Color Jade = Color.FromArgb(85, 116, 99);          // #557463
        public static readonly Color Amber = Color.FromArgb(176, 122, 42);
    }

    internal sealed class StyledButton : Button
    {
        private readonly Color _normalBg;
        private readonly Color _hoverBg;
        private readonly Color _borderColor;
        private bool _hovered;

        public StyledButton(string text, Color bg, Color hoverBg, Color fg, Color borderColor, float fontSize = 10.5f, FontStyle style = FontStyle.Regular)
        {
            Text = text;
            _normalBg = bg;
            _hoverBg = hoverBg;
            _borderColor = borderColor;
            ForeColor = fg;
            BackColor = bg;
            Font = new Font("Microsoft YaHei UI", fontSize, style);
            FlatStyle = FlatStyle.Flat;
            FlatAppearance.BorderSize = 0;
            Cursor = Cursors.Hand;
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer, true);
        }

        protected override void OnMouseEnter(EventArgs e) { _hovered = true; Invalidate(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { _hovered = false; Invalidate(); base.OnMouseLeave(e); }

        protected override void OnPaint(PaintEventArgs e)
        {
            var g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.Clear(Parent != null ? Parent.BackColor : Theme.Paper);

            var rect = new Rectangle(0, 0, Width - 1, Height - 1);
            int radius = 10;
            using (var path = CreateRoundedRect(rect, radius))
            using (var bgBrush = new SolidBrush(Enabled ? (_hovered ? _hoverBg : _normalBg) : Theme.PaperSunken))
            using (var pen = new Pen(_borderColor, 1f))
            {
                g.FillPath(bgBrush, path);
                if (_borderColor != Color.Transparent) g.DrawPath(pen, path);
            }

            TextRenderer.DrawText(
                g, Text, Font, rect,
                Enabled ? ForeColor : Theme.Ink2,
                TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis
            );
        }

        private static GraphicsPath CreateRoundedRect(Rectangle bounds, int radius)
        {
            int d = radius * 2;
            var path = new GraphicsPath();
            path.AddArc(bounds.X, bounds.Y, d, d, 180, 90);
            path.AddArc(bounds.Right - d, bounds.Y, d, d, 270, 90);
            path.AddArc(bounds.Right - d, bounds.Bottom - d, d, d, 0, 90);
            path.AddArc(bounds.X, bounds.Bottom - d, d, d, 90, 90);
            path.CloseFigure();
            return path;
        }
    }

    internal sealed class LauncherForm : Form
    {
        internal const string AppTitle = "巷口小馆 3.0 门店控制台";
        private readonly string _serverEntry;
        private readonly string _backendDir;
        private readonly string _envFile;
        private readonly string _envExampleFile;
        private readonly string _logDir;
        private readonly string _logFile;
        private readonly string _pidFile;
        private readonly string _tmpDir;
        private readonly string _credDir;

        private readonly ChildProcessJob _job = new ChildProcessJob();
        private readonly object _logLock = new object();
        private readonly SemaphoreSlim _lifecycleLock = new SemaphoreSlim(1, 1);

        private Process _serverProcess;
        private bool _attachedExisting;
        private volatile bool _isRestarting;
        private volatile bool _isExiting;
        private bool _shownTrayTip;
        private int _port = 5173;
        private string _lanIp = "127.0.0.1";
        private string _todayCredFile = "";
        private string _freshInitMessage;
        private readonly bool _selfTestRestart;

        private NotifyIcon _trayIcon;
        private Label _statusDot;
        private Label _statusLabel;
        private Label _subStatusLabel;
        private StyledButton _btnAdmin;
        private StyledButton _btnKds;
        private StyledButton _btnCustomer;
        private Label _lanCustomerUrl;
        private Label _lanKdsUrl;
        private StyledButton _btnRestart;
        private Label _footerTip;

        public LauncherForm(string rootDir, bool selfTestRestart = false)
        {
            _selfTestRestart = selfTestRestart;
            _backendDir = Path.Combine(rootDir, "backend");
            _serverEntry = Path.GetFullPath(Path.Combine(_backendDir, "dist", "server.js"));
            _envFile = Path.Combine(_backendDir, ".env");
            _envExampleFile = Path.Combine(_backendDir, ".env.example");
            _logDir = Path.Combine(_backendDir, "logs");
            _logFile = Path.Combine(_logDir, "server.log");
            _pidFile = Path.Combine(_logDir, "server.pid");
            _tmpDir = Path.Combine(_backendDir, "data", ".tmp");
            _credDir = Path.Combine(rootDir, "门店凭据记录");

            Icon appIcon = null;
            try { appIcon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }

            Text = AppTitle;
            if (appIcon != null) Icon = appIcon;
            StartPosition = FormStartPosition.CenterScreen;
            FormBorderStyle = FormBorderStyle.FixedSingle;
            MaximizeBox = false;
            ClientSize = new Size(560, 566);
            BackColor = Theme.Paper;
            ForeColor = Theme.Ink;
            Font = new Font("Microsoft YaHei UI", 9.5f);

            BuildUi(appIcon);
            BuildTray(appIcon);
        }

        private void BuildUi(Icon appIcon)
        {
            // 顶部品牌头
            var header = new Panel { Location = new Point(24, 20), Size = new Size(512, 64), BackColor = Theme.Paper };
            var logoBox = new PictureBox
            {
                Location = new Point(0, 6),
                Size = new Size(52, 52),
                SizeMode = PictureBoxSizeMode.Zoom,
                BackColor = Color.Transparent
            };
            if (appIcon != null) logoBox.Image = appIcon.ToBitmap();

            var title = new Label
            {
                Text = "巷口小馆",
                Location = new Point(66, 4),
                Size = new Size(200, 32),
                Font = new Font("SimSun", 19f, FontStyle.Bold),
                ForeColor = Theme.Ink
            };
            var subtitle = new Label
            {
                Text = "3.0 门店控制台 · 点餐与后厨协同",
                Location = new Point(68, 38),
                Size = new Size(260, 20),
                Font = new Font("Microsoft YaHei UI", 9f),
                ForeColor = Theme.Ink2
            };

            var statusPill = new Panel
            {
                Location = new Point(352, 14),
                Size = new Size(160, 34),
                BackColor = Theme.PaperRaised
            };
            statusPill.Paint += (s, e) =>
            {
                using (var pen = new Pen(Theme.Line, 1f))
                    e.Graphics.DrawRectangle(pen, 0, 0, statusPill.Width - 1, statusPill.Height - 1);
            };
            _statusDot = new Label
            {
                Text = "●",
                Location = new Point(12, 7),
                Size = new Size(18, 20),
                ForeColor = Theme.Amber,
                Font = new Font("Microsoft YaHei UI", 10f)
            };
            _statusLabel = new Label
            {
                Text = "正在启动服务…",
                Location = new Point(32, 8),
                Size = new Size(122, 18),
                ForeColor = Theme.Ink,
                Font = new Font("Microsoft YaHei UI", 9f, FontStyle.Bold)
            };
            statusPill.Controls.Add(_statusDot);
            statusPill.Controls.Add(_statusLabel);

            header.Controls.Add(logoBox);
            header.Controls.Add(title);
            header.Controls.Add(subtitle);
            header.Controls.Add(statusPill);
            Controls.Add(header);

            var sep1 = new Panel { Location = new Point(24, 92), Size = new Size(512, 1), BackColor = Theme.Line };
            Controls.Add(sep1);

            // 主操作区卡片：三端入口
            var cardMain = CreateCard(24, 108, 512, 224);
            var section1 = new Label
            {
                Text = "门店快捷入口（点击以独立窗口打开）",
                Location = new Point(18, 14),
                Size = new Size(320, 22),
                Font = new Font("Microsoft YaHei UI", 9.5f, FontStyle.Bold),
                ForeColor = Theme.Ink
            };
            _subStatusLabel = new Label
            {
                Text = "本地服务准备中…",
                Location = new Point(320, 15),
                Size = new Size(174, 20),
                TextAlign = ContentAlignment.MiddleRight,
                Font = new Font("Microsoft YaHei UI", 8.5f),
                ForeColor = Theme.Ink2
            };

            _btnAdmin = new StyledButton(
                "打开店主管理后台   ·   菜品 / 改价售罄 / 营业额 / AI 配置",
                Theme.Cinnabar, Theme.CinnabarHover, Theme.PaperRaised, Color.Transparent, 10.5f, FontStyle.Bold)
            { Location = new Point(18, 48), Size = new Size(476, 48), Enabled = false };
            _btnAdmin.Click += (s, e) => OpenAppWindow(LocalUrl("/admin/login"), false);

            _btnKds = new StyledButton(
                "打开后厨接单屏 (KDS)   ·   新单提示音 / 三栏看板 / 58mm 小票",
                Theme.Ink, Color.FromArgb(52, 48, 44), Theme.PaperRaised, Color.Transparent, 10f, FontStyle.Bold)
            { Location = new Point(18, 106), Size = new Size(476, 46), Enabled = false };
            _btnKds.Click += (s, e) => OpenAppWindow(LocalUrl("/kds/start"), false);

            _btnCustomer = new StyledButton(
                "打开顾客点单端（手机竖屏）   ·   扫码菜单 / AI 点单 / 长辈模式",
                Theme.PaperRaised, Theme.PaperSunken, Theme.Ink, Theme.Line, 10f, FontStyle.Regular)
            { Location = new Point(18, 162), Size = new Size(476, 44), Enabled = false };
            _btnCustomer.Click += (s, e) => OpenAppWindow(LocalUrl("/"), true);

            cardMain.Controls.Add(section1);
            cardMain.Controls.Add(_subStatusLabel);
            cardMain.Controls.Add(_btnAdmin);
            cardMain.Controls.Add(_btnKds);
            cardMain.Controls.Add(_btnCustomer);
            Controls.Add(cardMain);

            // 局域网手机与平板接入卡片
            var cardLan = CreateCard(24, 346, 512, 128);
            var section2 = new Label
            {
                Text = "同 Wi-Fi 手机与平板接入地址",
                Location = new Point(18, 14),
                Size = new Size(280, 22),
                Font = new Font("Microsoft YaHei UI", 9.5f, FontStyle.Bold),
                ForeColor = Theme.Ink
            };
            var lanHint = new Label
            {
                Text = "连入同一店面网络即可访问",
                Location = new Point(310, 15),
                Size = new Size(184, 20),
                TextAlign = ContentAlignment.MiddleRight,
                Font = new Font("Microsoft YaHei UI", 8.5f),
                ForeColor = Theme.Ink2
            };

            var lblC = new Label { Text = "顾客端：", Location = new Point(18, 48), Size = new Size(64, 26), TextAlign = ContentAlignment.MiddleLeft, ForeColor = Theme.Ink2 };
            _lanCustomerUrl = new Label
            {
                Text = "正在检测局域网地址…",
                Location = new Point(82, 48),
                Size = new Size(336, 26),
                TextAlign = ContentAlignment.MiddleLeft,
                Font = new Font("Consolas", 9.5f),
                ForeColor = Theme.Ink
            };
            var copyC = new StyledButton("复制", Theme.Paper, Theme.PaperSunken, Theme.Ink, Theme.Line, 8.5f)
            { Location = new Point(426, 46), Size = new Size(68, 28) };
            copyC.Click += (s, e) => CopyWithFeedback(_lanCustomerUrl.Text, "已复制顾客端地址");

            var lblK = new Label { Text = "后厨屏：", Location = new Point(18, 84), Size = new Size(64, 26), TextAlign = ContentAlignment.MiddleLeft, ForeColor = Theme.Ink2 };
            _lanKdsUrl = new Label
            {
                Text = "正在检测局域网地址…",
                Location = new Point(82, 84),
                Size = new Size(336, 26),
                TextAlign = ContentAlignment.MiddleLeft,
                Font = new Font("Consolas", 9.5f),
                ForeColor = Theme.Ink
            };
            var copyK = new StyledButton("复制", Theme.Paper, Theme.PaperSunken, Theme.Ink, Theme.Line, 8.5f)
            { Location = new Point(426, 82), Size = new Size(68, 28) };
            copyK.Click += (s, e) => CopyWithFeedback(_lanKdsUrl.Text, "已复制后厨屏地址");

            cardLan.Controls.Add(section2);
            cardLan.Controls.Add(lanHint);
            cardLan.Controls.Add(lblC);
            cardLan.Controls.Add(_lanCustomerUrl);
            cardLan.Controls.Add(copyC);
            cardLan.Controls.Add(lblK);
            cardLan.Controls.Add(_lanKdsUrl);
            cardLan.Controls.Add(copyK);
            Controls.Add(cardLan);

            // 底部运维操作栏（5 个均匀按钮）
            var btnCred = new StyledButton("今日凭据", Theme.PaperRaised, Theme.PaperSunken, Theme.Ink, Theme.Line, 9f, FontStyle.Bold)
            { Location = new Point(24, 488), Size = new Size(96, 34) };
            btnCred.Click += (s, e) =>
            {
                if (string.IsNullOrEmpty(_todayCredFile) || !File.Exists(_todayCredFile)) WriteDailyCredentialsFile();
                OpenTextFile(_todayCredFile);
            };

            var btnEnv = new StyledButton("编辑配置", Theme.PaperRaised, Theme.PaperSunken, Theme.Ink, Theme.Line, 9f)
            { Location = new Point(128, 488), Size = new Size(92, 34) };
            btnEnv.Click += (s, e) => OpenTextFile(_envFile);

            var btnLog = new StyledButton("运行日志", Theme.PaperRaised, Theme.PaperSunken, Theme.Ink, Theme.Line, 9f)
            { Location = new Point(228, 488), Size = new Size(92, 34) };
            btnLog.Click += (s, e) => OpenTextFile(_logFile);

            _btnRestart = new StyledButton("重启服务", Theme.PaperRaised, Theme.PaperSunken, Theme.Ink, Theme.Line, 9f)
            { Location = new Point(328, 488), Size = new Size(92, 34), Enabled = false };
            _btnRestart.Click += async (s, e) => await RestartServiceAsync();

            var btnExit = new StyledButton("停止并退出", Theme.PaperRaised, Color.FromArgb(247, 232, 230), Theme.Cinnabar, Theme.Cinnabar, 9f, FontStyle.Bold)
            { Location = new Point(428, 488), Size = new Size(108, 34) };
            btnExit.Click += (s, e) => ShutdownAndExit();

            _footerTip = new Label
            {
                Text = "提示：关闭本窗口会最小化到右下角托盘，门店服务持续运行不中断。",
                Location = new Point(24, 532),
                Size = new Size(512, 22),
                Font = new Font("Microsoft YaHei UI", 8.5f),
                ForeColor = Theme.Ink2
            };

            Controls.Add(btnCred);
            Controls.Add(btnEnv);
            Controls.Add(btnLog);
            Controls.Add(_btnRestart);
            Controls.Add(btnExit);
            Controls.Add(_footerTip);
        }

        private static Panel CreateCard(int x, int y, int w, int h)
        {
            var p = new Panel { Location = new Point(x, y), Size = new Size(w, h), BackColor = Theme.PaperRaised };
            p.Paint += (s, e) =>
            {
                using (var pen = new Pen(Theme.Line, 1f))
                    e.Graphics.DrawRectangle(pen, 0, 0, p.Width - 1, p.Height - 1);
            };
            return p;
        }

        private void BuildTray(Icon appIcon)
        {
            var menu = new ContextMenuStrip();
            menu.Items.Add("显示门店控制台", null, (s, e) => ShowAndActivate());
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("打开店主管理后台", null, (s, e) => OpenAppWindow(LocalUrl("/admin/login"), false));
            menu.Items.Add("打开后厨接单屏 (KDS)", null, (s, e) => OpenAppWindow(LocalUrl("/kds/start"), false));
            menu.Items.Add("打开顾客点单端", null, (s, e) => OpenAppWindow(LocalUrl("/"), true));
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("打开今日凭据 (txt)", null, (s, e) =>
            {
                if (string.IsNullOrEmpty(_todayCredFile) || !File.Exists(_todayCredFile)) WriteDailyCredentialsFile();
                OpenTextFile(_todayCredFile);
            });
            menu.Items.Add("重启门店服务", null, async (s, e) => await RestartServiceAsync());
            menu.Items.Add("查看运行日志", null, (s, e) => OpenTextFile(_logFile));
            menu.Items.Add("关于", null, (s, e) => MessageBox.Show(this, AppTitle, "关于", MessageBoxButtons.OK, MessageBoxIcon.Information));
            menu.Items.Add("停止服务并退出", null, (s, e) => ShutdownAndExit());

            _trayIcon = new NotifyIcon
            {
                Icon = appIcon ?? SystemIcons.Application,
                Text = AppTitle,
                Visible = true,
                ContextMenuStrip = menu
            };
            _trayIcon.DoubleClick += (s, e) => ShowAndActivate();
        }

        public void ShowAndActivate()
        {
            if (InvokeRequired)
            {
                BeginInvoke(new Action(ShowAndActivate));
                return;
            }
            if (!Visible) Show();
            if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
            Activate();
            TopMost = true;
            TopMost = false;
        }

        protected override async void OnShown(EventArgs e)
        {
            base.OnShown(e);
            await StartServiceAsync();
            if (_selfTestRestart)
            {
                await Task.Delay(500);
                await RestartServiceAsync();
            }
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            if (!_isExiting && e.CloseReason == CloseReason.UserClosing)
            {
                e.Cancel = true;
                Hide();
                if (!_shownTrayTip)
                {
                    _shownTrayTip = true;
                    _trayIcon.ShowBalloonTip(3000, "巷口小馆仍在后台运行", "手机和平板可继续正常点单与接单。双击右下角印章图标可重新打开，右键可退出。", ToolTipIcon.Info);
                }
                return;
            }
            base.OnFormClosing(e);
        }

        private string LocalUrl(string path)
        {
            return "http://127.0.0.1:" + _port + path;
        }

        private void SetFooterTip(string text, Color color)
        {
            if (InvokeRequired)
            {
                BeginInvoke(new Action(() => SetFooterTip(text, color)));
                return;
            }
            _footerTip.Text = text;
            _footerTip.ForeColor = color;
        }

        private void CopyWithFeedback(string text, string tip)
        {
            try
            {
                Clipboard.SetText(text);
                SetFooterTip("✓ " + tip + "：" + text, Theme.Jade);
            }
            catch { }
        }

        private void SetStatus(string label, Color dotColor, string sub, bool ready, bool allowRestart = true)
        {
            if (InvokeRequired)
            {
                BeginInvoke(new Action(() => SetStatus(label, dotColor, sub, ready, allowRestart)));
                return;
            }
            _statusLabel.Text = label;
            _statusDot.ForeColor = dotColor;
            _subStatusLabel.Text = sub;
            _btnAdmin.Enabled = ready;
            _btnKds.Enabled = ready;
            _btnCustomer.Enabled = ready;
            _btnRestart.Enabled = allowRestart;
            if (_trayIcon != null) _trayIcon.Text = AppTitle + " · " + label + " (:" + _port + ")";
        }

        private async Task StartServiceAsync()
        {
            await _lifecycleLock.WaitAsync();
            try
            {
                await StartServiceCoreAsync();
            }
            finally
            {
                _lifecycleLock.Release();
            }
        }

        private async Task StartServiceCoreAsync()
        {
            SetStatus("正在启动服务…", Theme.Amber, "初始化配置与数据…", false, false);
            try
            {
                Directory.CreateDirectory(_logDir);
                Directory.CreateDirectory(_tmpDir);
                EnsureEnvFile();
                var envMap = ParseEnvFile();
                _port = ReadPort(envMap);
                _lanIp = DetectLanIp();
                UpdateLanUrls();

                // 每次打开自动生成/刷新当天日期命名的三端访问与凭据 txt 文本
                WriteDailyCredentialsFile(envMap);

                if (!File.Exists(_serverEntry))
                {
                    throw new FileNotFoundException("未找到编译后的后端服务文件：" + _serverEntry + "，请先在 backend 目录执行 npm run build。");
                }

                if (await ProbeHealthAsync(1000))
                {
                    _attachedExisting = true;
                    SetStatus("服务运行中", Theme.Jade, "端口 " + _port + " · 已连接现有服务", true, true);
                    SetFooterTip("✓ 已更新今日凭据：" + Path.GetFileName(_todayCredFile), Theme.Jade);
                    return;
                }

                string nodeExe = FindNodeExecutable();
                if (string.IsNullOrEmpty(nodeExe))
                {
                    throw new FileNotFoundException("未找到 Node.js 运行环境，请确认已安装 Node.js 22+ 并配置到系统 PATH。");
                }

                _attachedExisting = false;
                var psi = new ProcessStartInfo
                {
                    FileName = nodeExe,
                    Arguments = "\"" + _serverEntry + "\"",
                    WorkingDirectory = _backendDir,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    RedirectStandardOutput = true,
                    RedirectStandardError = true,
                    StandardOutputEncoding = Encoding.UTF8,
                    StandardErrorEncoding = Encoding.UTF8
                };
                psi.EnvironmentVariables["TEMP"] = _tmpDir;
                psi.EnvironmentVariables["TMP"] = _tmpDir;
                psi.EnvironmentVariables["TMPDIR"] = _tmpDir;

                RotateLogIfNeeded();
                AppendLog("=== 启动巷口小馆 3.0 服务 (" + DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + ") ===");
                var proc = new Process { StartInfo = psi, EnableRaisingEvents = true };
                proc.OutputDataReceived += (s, ev) => { if (!string.IsNullOrEmpty(ev.Data)) AppendLog(ev.Data); };
                proc.ErrorDataReceived += (s, ev) => { if (!string.IsNullOrEmpty(ev.Data)) AppendLog("[ERR] " + ev.Data); };
                proc.Exited += (s, ev) =>
                {
                    // 仅在非主动退出/重启且该进程仍是当前托管进程时上报异常退出，绝不访问已释放句柄
                    if (_isExiting || _isRestarting || !ReferenceEquals(_serverProcess, proc)) return;
                    int exitCode = -1;
                    try { exitCode = proc.ExitCode; } catch { }
                    AppendLog("[EXIT] 后端进程意外退出，退出码：" + exitCode);
                    SetStatus("服务已停止", Theme.Cinnabar, "进程退出，请查看日志或点击重启", false, true);
                };

                proc.Start();
                _serverProcess = proc;
                _job.AddProcess(proc);
                proc.BeginOutputReadLine();
                proc.BeginErrorReadLine();
                try { File.WriteAllText(_pidFile, proc.Id.ToString(), new UTF8Encoding(false)); } catch { }

                bool ok = await WaitForReadyAsync(proc, 15000);
                if (!ok)
                {
                    throw new TimeoutException("服务在 15 秒内未就绪，请点击「运行日志」排查原因。");
                }

                SetStatus("服务运行中", Theme.Jade, "端口 " + _port + " · 一切就绪", true, true);
                SetFooterTip("✓ 今日三端凭据已保存至：门店凭据记录\\" + Path.GetFileName(_todayCredFile), Theme.Jade);

                if (!string.IsNullOrEmpty(_freshInitMessage) && !_selfTestRestart)
                {
                    string msg = _freshInitMessage;
                    _freshInitMessage = null;
                    MessageBox.Show(this, msg, "巷口小馆 · 首次开店初始化完成", MessageBoxButtons.OK, MessageBoxIcon.Information);
                }
            }
            catch (Exception ex)
            {
                AppendLog("[LAUNCHER_ERROR] " + ex.ToString());
                SetStatus("启动失败", Theme.Cinnabar, "请查看日志或检查配置", false, true);
                if (!_selfTestRestart)
                {
                    MessageBox.Show(this, ex.Message, "巷口小馆启动提示", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                }
            }
        }

        private async Task RestartServiceAsync()
        {
            await _lifecycleLock.WaitAsync();
            _isRestarting = true;
            try
            {
                SetStatus("正在重启服务…", Theme.Amber, "正在停止旧服务…", false, false);
                AppendLog("=== 用户触发重启服务 (" + DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + ") ===");

                if (_attachedExisting)
                {
                    await Task.Run(() => StopExistingByPidFile());
                    _attachedExisting = false;
                }
                else
                {
                    await Task.Run(() => StopManagedProcess());
                }

                await WaitForPortClosedAsync(4000);
                _isRestarting = false;
                await StartServiceCoreAsync();
                if (_btnAdmin.Enabled)
                {
                    SetFooterTip("✓ 服务已于 " + DateTime.Now.ToString("HH:mm:ss") + " 重启完成，凭据文件已同步更新", Theme.Jade);
                }
            }
            catch (Exception ex)
            {
                AppendLog("[RESTART_ERROR] " + ex.ToString());
                SetStatus("重启失败", Theme.Cinnabar, "请查看运行日志", false, true);
            }
            finally
            {
                _isRestarting = false;
                _lifecycleLock.Release();
            }
        }

        private void StopExistingByPidFile()
        {
            int pid;
            if (!int.TryParse(File.ReadAllText(_pidFile).Trim(), out pid) || pid <= 0)
                throw new InvalidOperationException("无有效的门店服务进程号，已取消重启。");

            using (var process = Process.GetProcessById(pid))
            {
                if (process.Handle == IntPtr.Zero || process.HasExited ||
                    !string.Equals(process.ProcessName, "node", StringComparison.OrdinalIgnoreCase) ||
                    !HasProjectServerCommandLine(pid))
                    throw new InvalidOperationException("无法确认进程属于本门店服务，已取消重启。");

                process.Kill();
                if (!process.WaitForExit(3000)) throw new TimeoutException("等待旧服务退出超时。");
            }
            File.Delete(_pidFile);
        }

        private bool HasProjectServerCommandLine(int pid)
        {
            using (var process = new ManagementObject("Win32_Process.Handle='" + pid + "'"))
            {
                string commandLine = process["CommandLine"] as string;
                if (string.IsNullOrWhiteSpace(commandLine)) return false;
                int count;
                IntPtr args = NativeMethods.CommandLineToArgvW(commandLine, out count);
                if (args == IntPtr.Zero) return false;
                try
                {
                    if (count < 2) return false;
                    string script = Marshal.PtrToStringUni(Marshal.ReadIntPtr(args, IntPtr.Size));
                    return string.Equals(script.Replace(Path.AltDirectorySeparatorChar, Path.DirectorySeparatorChar), _serverEntry, StringComparison.OrdinalIgnoreCase);
                }
                finally { NativeMethods.LocalFree(args); }
            }
        }

        private void StopManagedProcess()
        {
            var proc = Interlocked.Exchange(ref _serverProcess, null);
            if (proc != null)
            {
                try
                {
                    if (!proc.HasExited)
                    {
                        proc.Kill();
                        proc.WaitForExit(3000);
                    }
                }
                catch { }
                finally
                {
                    try { proc.Dispose(); } catch { }
                }
            }
            try { if (File.Exists(_pidFile)) File.Delete(_pidFile); } catch { }
        }

        private async Task WaitForPortClosedAsync(int timeoutMs)
        {
            var sw = Stopwatch.StartNew();
            while (sw.ElapsedMilliseconds < timeoutMs)
            {
                if (!await ProbeHealthAsync(400)) return;
                await Task.Delay(200);
            }
        }

        private void ShutdownAndExit()
        {
            _isExiting = true;
            if (!_attachedExisting) StopManagedProcess();
            _job.Dispose();
            if (_trayIcon != null)
            {
                _trayIcon.Visible = false;
                _trayIcon.Dispose();
            }
            Application.Exit();
        }

        private static string GenerateRandomHex(int bytes)
        {
            byte[] raw = new byte[bytes];
            using (var rng = new RNGCryptoServiceProvider()) rng.GetBytes(raw);
            return BitConverter.ToString(raw).Replace("-", "").ToLowerInvariant();
        }

        private static string GenerateStorePin()
        {
            string[] weak = { "0000", "1111", "1234", "2222", "6666", "8888", "9999" };
            byte[] raw = new byte[4];
            using (var rng = new RNGCryptoServiceProvider())
            {
                for (int i = 0; i < 32; i++)
                {
                    rng.GetBytes(raw);
                    int num = (int)(BitConverter.ToUInt32(raw, 0) % 9000) + 1000;
                    string pin = num.ToString();
                    if (!weak.Contains(pin)) return pin;
                }
            }
            return "2580";
        }

        private static string GenerateStorePassword()
        {
            const string chars = "abcdefghjkmnpqrstuvwxyz23456789";
            byte[] raw = new byte[8];
            using (var rng = new RNGCryptoServiceProvider()) rng.GetBytes(raw);
            var sb = new StringBuilder("Xk");
            for (int i = 0; i < raw.Length; i++) sb.Append(chars[raw[i] % chars.Length]);
            return sb.ToString();
        }

        private void EnsureEnvFile()
        {
            if (File.Exists(_envFile)) return;
            string content = File.Exists(_envExampleFile)
                ? File.ReadAllText(_envExampleFile, Encoding.UTF8)
                : "PORT=5173\nHOST=0.0.0.0\nNODE_ENV=production\nCOOKIE_SECURE=auto\nDATABASE_URL=\"file:../data/xiangkou.db\"\nAPP_SECRET=\"\"\nINIT_ADMIN_USER=\"admin\"\nINIT_ADMIN_PASS=\"\"\nINIT_KDS_PIN=\"\"\nSERVE_FRONTEND=\"true\"\nFRONTEND_DIR=\"../frontend/apps\"\n";

            string strongSecret = GenerateRandomHex(32);
            string initPass = GenerateStorePassword();
            string initPin = GenerateStorePin();

            var lines = content.Replace("\r\n", "\n").Split('\n');
            var output = new List<string>();
            bool hasSecret = false, hasNodeEnv = false, hasCookieSecure = false, hasAdminPass = false, hasKdsPin = false;
            foreach (var rawLine in lines)
            {
                var line = rawLine;
                string trimmed = line.TrimStart();
                if (trimmed.StartsWith("APP_SECRET=")) { line = "APP_SECRET=\"" + strongSecret + "\""; hasSecret = true; }
                else if (trimmed.StartsWith("NODE_ENV=")) { line = "NODE_ENV=production"; hasNodeEnv = true; }
                else if (trimmed.StartsWith("COOKIE_SECURE=")) { line = "COOKIE_SECURE=auto"; hasCookieSecure = true; }
                else if (trimmed.StartsWith("INIT_ADMIN_PASS=")) { line = "INIT_ADMIN_PASS=\"" + initPass + "\""; hasAdminPass = true; }
                else if (trimmed.StartsWith("INIT_KDS_PIN=")) { line = "INIT_KDS_PIN=\"" + initPin + "\""; hasKdsPin = true; }
                output.Add(line);
            }
            if (!hasSecret) output.Add("APP_SECRET=\"" + strongSecret + "\"");
            if (!hasNodeEnv) output.Add("NODE_ENV=production");
            if (!hasCookieSecure) output.Add("COOKIE_SECURE=auto");
            if (!hasAdminPass) output.Add("INIT_ADMIN_PASS=\"" + initPass + "\"");
            if (!hasKdsPin) output.Add("INIT_KDS_PIN=\"" + initPin + "\"");

            File.WriteAllText(_envFile, string.Join(Environment.NewLine, output) + Environment.NewLine, new UTF8Encoding(false));
            string dateFile = DateTime.Now.ToString("yyyy-MM-dd") + "-门店访问与凭据.txt";
            _freshInitMessage =
                "已为本门店自动生成独立安全配置（仅首次生成，以后重启不会重置密码）：\r\n\r\n" +
                "  店主后台账号：admin\r\n" +
                "  店主初始密码：" + initPass + "\r\n" +
                "  后厨接单口令：" + initPin + "\r\n\r\n" +
                "三端地址与凭据已同步写入：\r\n" +
                "  门店凭据记录\\" + dateFile + "\r\n\r\n" +
                "以后随时可点击控制台底部「今日凭据」查看，登录后台后也可自行修改密码与口令。";
        }

        private Dictionary<string, string> ParseEnvFile()
        {
            var map = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            try
            {
                if (!File.Exists(_envFile)) return map;
                foreach (var raw in File.ReadAllLines(_envFile, Encoding.UTF8))
                {
                    string line = raw.Trim();
                    if (string.IsNullOrEmpty(line) || line.StartsWith("#")) continue;
                    int eq = line.IndexOf('=');
                    if (eq <= 0) continue;
                    string k = line.Substring(0, eq).Trim();
                    string v = line.Substring(eq + 1).Trim().Trim('"', '\'');
                    map[k] = v;
                }
            }
            catch { }
            return map;
        }

        private static int ReadPort(Dictionary<string, string> envMap)
        {
            string val;
            int parsed;
            if (envMap.TryGetValue("PORT", out val) && int.TryParse(val, out parsed) && parsed > 0 && parsed < 65536)
                return parsed;
            return 5173;
        }

        private void WriteDailyCredentialsFile(Dictionary<string, string> envMap = null)
        {
            try
            {
                if (envMap == null) envMap = ParseEnvFile();
                Directory.CreateDirectory(_credDir);
                string today = DateTime.Now.ToString("yyyy-MM-dd");
                _todayCredFile = Path.Combine(_credDir, today + "-门店访问与凭据.txt");

                string adminUser = envMap.ContainsKey("INIT_ADMIN_USER") && !string.IsNullOrEmpty(envMap["INIT_ADMIN_USER"])
                    ? envMap["INIT_ADMIN_USER"] : "admin";
                string adminPass = envMap.ContainsKey("INIT_ADMIN_PASS") && !string.IsNullOrEmpty(envMap["INIT_ADMIN_PASS"])
                    ? envMap["INIT_ADMIN_PASS"] : "（请查看 backend\\.env）";
                string kdsPin = envMap.ContainsKey("INIT_KDS_PIN") && !string.IsNullOrEmpty(envMap["INIT_KDS_PIN"])
                    ? envMap["INIT_KDS_PIN"] : "（请查看 backend\\.env）";

                string lanBase = "http://" + _lanIp + ":" + _port;
                string localBase = "http://127.0.0.1:" + _port;

                var sb = new StringBuilder();
                sb.AppendLine("============================================================");
                sb.AppendLine("              巷口小馆 · 门店三端访问地址与凭据");
                sb.AppendLine("============================================================");
                sb.AppendLine("记录日期：" + DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss"));
                sb.AppendLine("服务端口：" + _port + "（本机与店面同 Wi-Fi 设备均可访问）");
                sb.AppendLine("密码说明：密码仅在首次开店时生成一次，以后重启服务不会重置。");
                sb.AppendLine();
                sb.AppendLine("------------------------------------------------------------");
                sb.AppendLine("【一、店主管理后台（Admin）】");
                sb.AppendLine("  本机访问地址：" + localBase + "/admin/login");
                sb.AppendLine("  局域网地址  ：" + lanBase + "/admin/login");
                sb.AppendLine("  管理员账号  ：" + adminUser);
                sb.AppendLine("  初始登录密码：" + adminPass);
                sb.AppendLine("  说明：如您已在后台「店长 → 修改密码」改过密码，请使用修改后的新密码。");
                sb.AppendLine();
                sb.AppendLine("------------------------------------------------------------");
                sb.AppendLine("【二、后厨接单屏（KDS）】");
                sb.AppendLine("  本机访问地址：" + localBase + "/kds/start");
                sb.AppendLine("  平板接入地址：" + lanBase + "/kds/start");
                sb.AppendLine("  初始4位口令 ：" + kdsPin);
                sb.AppendLine("  说明：如您已在后台「店铺设置 → 后厨」改过口令，请使用修改后的新口令。");
                sb.AppendLine();
                sb.AppendLine("------------------------------------------------------------");
                sb.AppendLine("【三、顾客扫码点单端（Customer H5）】");
                sb.AppendLine("  本机预览地址：" + localBase + "/");
                sb.AppendLine("  手机扫码地址：" + lanBase + "/");
                sb.AppendLine("  访问凭据    ：顾客扫码直接点单，无需密码。");
                sb.AppendLine();
                sb.AppendLine("------------------------------------------------------------");
                sb.AppendLine("配置文件路径：" + _envFile);
                sb.AppendLine("运行日志路径：" + _logFile);
                sb.AppendLine("安全提醒    ：本文件包含门店管理凭据，请妥善保存在门店电脑本地，勿公开外传。");
                sb.AppendLine("============================================================");

                // 使用 UTF-8 带 BOM 写入，保证 Windows 记事本双击打开 100% 不乱码
                File.WriteAllText(_todayCredFile, sb.ToString(), new UTF8Encoding(true));
            }
            catch (Exception ex)
            {
                AppendLog("[CRED_FILE_ERROR] " + ex.Message);
            }
        }

        private void UpdateLanUrls()
        {
            if (InvokeRequired)
            {
                BeginInvoke(new Action(UpdateLanUrls));
                return;
            }
            _lanCustomerUrl.Text = "http://" + _lanIp + ":" + _port + "/";
            _lanKdsUrl.Text = "http://" + _lanIp + ":" + _port + "/kds/start";
        }

        private static string DetectLanIp()
        {
            try
            {
                var candidates = new List<string>();
                foreach (var ni in NetworkInterface.GetAllNetworkInterfaces())
                {
                    if (ni.OperationalStatus != OperationalStatus.Up) continue;
                    if (ni.NetworkInterfaceType == NetworkInterfaceType.Loopback ||
                        ni.NetworkInterfaceType == NetworkInterfaceType.Tunnel) continue;
                    string desc = (ni.Description + " " + ni.Name).ToLowerInvariant();
                    if (desc.Contains("virtual") || desc.Contains("vmware") || desc.Contains("vbox") ||
                        desc.Contains("hyper-v") || desc.Contains("wsl") || desc.Contains("docker") ||
                        desc.Contains("tailscale") || desc.Contains("clash") || desc.Contains("sing-box"))
                        continue;

                    foreach (var ua in ni.GetIPProperties().UnicastAddresses)
                    {
                        if (ua.Address.AddressFamily != AddressFamily.InterNetwork) continue;
                        string ip = ua.Address.ToString();
                        if (ip.StartsWith("127.") || ip.StartsWith("169.254.")) continue;
                        candidates.Add(ip);
                    }
                }
                string preferred = candidates.FirstOrDefault(ip => ip.StartsWith("192.168."))
                                   ?? candidates.FirstOrDefault(ip => ip.StartsWith("10."))
                                   ?? candidates.FirstOrDefault();
                if (!string.IsNullOrEmpty(preferred)) return preferred;
            }
            catch { }
            return "127.0.0.1";
        }

        private static string FindNodeExecutable()
        {
            string pathEnv = Environment.GetEnvironmentVariable("PATH") ?? "";
            foreach (var dir in pathEnv.Split(new[] { ';' }, StringSplitOptions.RemoveEmptyEntries))
            {
                try
                {
                    string candidate = Path.Combine(dir.Trim(), "node.exe");
                    if (File.Exists(candidate)) return candidate;
                }
                catch { }
            }
            string[] fallbacks =
            {
                @"D:\Node.js\node.exe",
                @"E:\nodejs\node.exe",
                @"C:\Program Files\nodejs\node.exe"
            };
            return fallbacks.FirstOrDefault(File.Exists);
        }

        private async Task<bool> WaitForReadyAsync(Process proc, int timeoutMs)
        {
            var sw = Stopwatch.StartNew();
            while (sw.ElapsedMilliseconds < timeoutMs)
            {
                if (proc != null && proc.HasExited) return false;
                if (await ProbeHealthAsync(1000)) return true;
                await Task.Delay(250);
            }
            return false;
        }

        private async Task<bool> ProbeHealthAsync(int timeoutMs)
        {
            return await Task.Run(() =>
            {
                try
                {
                    var req = (HttpWebRequest)WebRequest.Create(LocalUrl("/api/health"));
                    req.Method = "GET";
                    req.Timeout = timeoutMs;
                    req.ReadWriteTimeout = timeoutMs;
                    using (var resp = (HttpWebResponse)req.GetResponse())
                    {
                        return (int)resp.StatusCode == 200;
                    }
                }
                catch
                {
                    return false;
                }
            });
        }

        private static string FindAppBrowser()
        {
            string[] candidates =
            {
                @"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
                @"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
                @"C:\Program Files\Google\Chrome\Application\chrome.exe",
                @"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe"
            };
            return candidates.FirstOrDefault(File.Exists);
        }

        private void OpenAppWindow(string url, bool phoneSize)
        {
            try
            {
                string browser = FindAppBrowser();
                if (!string.IsNullOrEmpty(browser))
                {
                    string args = "--app=\"" + url + "\"";
                    if (phoneSize) args += " --window-size=410,860";
                    Process.Start(new ProcessStartInfo { FileName = browser, Arguments = args, UseShellExecute = false });
                }
                else
                {
                    Process.Start(new ProcessStartInfo { FileName = url, UseShellExecute = true });
                }
            }
            catch (Exception ex)
            {
                MessageBox.Show(this, "打开窗口失败：" + ex.Message, "巷口小馆", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            }
        }

        private void OpenTextFile(string filePath)
        {
            try
            {
                if (string.IsNullOrEmpty(filePath)) return;
                if (!File.Exists(filePath))
                {
                    Directory.CreateDirectory(Path.GetDirectoryName(filePath));
                    File.WriteAllText(filePath, "", new UTF8Encoding(true));
                }
                Process.Start(new ProcessStartInfo { FileName = "notepad.exe", Arguments = "\"" + filePath + "\"", UseShellExecute = false });
            }
            catch (Exception ex)
            {
                MessageBox.Show(this, "无法打开文件：" + ex.Message, "巷口小馆", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            }
        }

        private void RotateLogIfNeeded()
        {
            lock (_logLock)
            {
                Directory.CreateDirectory(_logDir);
                if (!File.Exists(_logFile) || new FileInfo(_logFile).Length <= 5L * 1024 * 1024) return;
                string backup = _logFile + ".1";
                if (File.Exists(backup)) File.Replace(_logFile, backup, null);
                else File.Move(_logFile, backup);
            }
        }

        private void AppendLog(string line)
        {
            lock (_logLock)
            {
                try
                {
                    File.AppendAllText(_logFile, line + Environment.NewLine, new UTF8Encoding(false));
                }
                catch { }
            }
        }
    }

    internal static class Program
    {
        private const string MutexName = "Global\\XiangkouXiaoguanDesktopLauncher_Mutex";
        private const string ShowEventName = "Global\\XiangkouXiaoguanDesktopLauncher_Show";

        [STAThread]
        private static void Main(string[] args)
        {
            try { NativeMethods.SetProcessDPIAware(); } catch { }
            Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            string rootDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\', '/');
            if (!Directory.Exists(Path.Combine(rootDir, "backend")) &&
                Directory.Exists(Path.Combine(Directory.GetParent(rootDir).FullName, "backend")))
            {
                rootDir = Directory.GetParent(rootDir).FullName;
            }
            string crashLog = Path.Combine(rootDir, "backend", "logs", "launcher-error.log");
            Application.ThreadException += (s, e) =>
            {
                try
                {
                    Directory.CreateDirectory(Path.GetDirectoryName(crashLog));
                    File.AppendAllText(crashLog, DateTime.Now.ToString("s") + " [UI_EX] " + e.Exception + Environment.NewLine);
                }
                catch { }
            };
            AppDomain.CurrentDomain.UnhandledException += (s, e) =>
            {
                try
                {
                    Directory.CreateDirectory(Path.GetDirectoryName(crashLog));
                    File.AppendAllText(crashLog, DateTime.Now.ToString("s") + " [DOMAIN_EX] " + e.ExceptionObject + Environment.NewLine);
                }
                catch { }
            };

            bool selfTestRestart = args != null && args.Any(a => a == "--self-test-restart");

            bool createdNew;
            using (var mutex = new Mutex(true, MutexName, out createdNew))
            {
                EventWaitHandle showEvent = null;
                try
                {
                    showEvent = new EventWaitHandle(false, EventResetMode.AutoReset, ShowEventName);
                }
                catch { }

                using (showEvent)
                {
                    if (!createdNew)
                    {
                        if (showEvent != null) showEvent.Set();
                        return;
                    }

                    using (var form = new LauncherForm(rootDir, selfTestRestart))
                    using (var watcher = new System.Windows.Forms.Timer { Interval = 250 })
                    {
                        if (showEvent != null)
                        {
                            watcher.Tick += (sender, e) =>
                            {
                                if (!form.IsDisposed && showEvent.WaitOne(0)) form.ShowAndActivate();
                            };
                            watcher.Start();
                        }
                        Application.Run(form);
                    }
                }
            }
        }
    }
}
