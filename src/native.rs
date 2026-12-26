//! The Windows parts Tauri has no API for.

use crate::{show_window, Account, Service};
use std::{
    cell::{Cell, RefCell},
    collections::BTreeMap,
    rc::Rc,
    sync::atomic::{AtomicU32, Ordering},
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Manager, Url};
use webview2_com::{
    take_pwstr,
    Microsoft::Web::WebView2::Win32::{
        ICoreWebView2Controller, ICoreWebView2Notification, ICoreWebView2Environment9, ICoreWebView2_11, ICoreWebView2_13, ICoreWebView2_15, ICoreWebView2_19, ICoreWebView2_2, ICoreWebView2_24, ICoreWebView2_3, ICoreWebView2_8,
        COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND, COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND_COMMAND,
        COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND_SEPARATOR, COREWEBVIEW2_KEY_EVENT_KIND, COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN,
        COREWEBVIEW2_FAVICON_IMAGE_FORMAT_PNG,
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
    },
    AcceleratorKeyPressedEventHandler, ContextMenuRequestedEventHandler, CustomItemSelectedEventHandler,
    ExecuteScriptCompletedHandler, FaviconChangedEventHandler, GetFaviconCompletedHandler,
    NotificationReceivedEventHandler, TrySuspendCompletedHandler,
};
use windows::{
    core::{w, Interface, Result, BOOL, HSTRING, PWSTR},
    Foundation::TypedEventHandler,
    Security::Cryptography::CryptographicBuffer,
    Win32::{
        Foundation::{ERROR_CANCELLED, HWND},
        Graphics::Gdi::{CombineRgn, CreateRoundRectRgn, DeleteObject, SetWindowRgn, RGN_DIFF},
        System::{
            Com::{CoCreateInstance, CoInitializeEx, IStream, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED},
            Registry::{RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ},
            SystemInformation::GetLocalTime,
        },
        UI::{
            Input::KeyboardAndMouse::{GetKeyState, VK_A, VK_CONTROL, VK_SHIFT},
            Shell::{
                FileOpenDialog, IFileOpenDialog, ShellExecuteW, FOS_FORCEFILESYSTEM, FOS_PICKFOLDERS, SIGDN_FILESYSPATH,
            },
            WindowsAndMessaging::SW_SHOWNORMAL,
        },
    },
    UI::Notifications::{ToastNotification, ToastNotificationManager, ToastTemplateType},
};

/// Windows only shows notifications from an app id it knows.
pub fn register_app_id() -> Result<()> {
    let name = w!("MessageNT");
    let bytes = (unsafe { name.len() } + 1) * 2;
    unsafe {
        RegSetKeyValueW(
            HKEY_CURRENT_USER,
            w!("Software\\Classes\\AppUserModelId\\MessageNT"),
            w!("DisplayName"),
            REG_SZ.0,
            Some(name.as_ptr().cast()),
            bytes as u32,
        )
    }
    .ok()
}

pub fn open_in_browser(url: &Url) {
    let url = HSTRING::from(url.as_str());
    unsafe { ShellExecuteW(None, w!("open"), &url, None, None, SW_SHOWNORMAL) };
}

/// Where the files that the pages download go.
pub fn set_download_folder(controller: &ICoreWebView2Controller, folder: &str) -> Result<()> {
    unsafe {
        let profile = controller.CoreWebView2()?.cast::<ICoreWebView2_13>()?.Profile()?;
        profile.SetDefaultDownloadFolderPath(&HSTRING::from(folder))
    }
}

/// Lets the user choose a folder; `None` if they cancel. Blocks, so call it from a thread of its own.
/// `owner`: the handle of the window that waits for the answer.
pub fn pick_folder(owner: isize) -> Result<Option<String>> {
    unsafe {
        CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok()?;
        let dialog: IFileOpenDialog = CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)?;
        dialog.SetOptions(FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM)?;
        dialog.SetTitle(w!("Chọn thư mục tải xuống"))?;
        match dialog.Show(Some(HWND(owner as _))) {
            Err(e) if e.code() == ERROR_CANCELLED.to_hresult() => return Ok(None),
            shown => shown?,
        }
        Ok(Some(take_pwstr(dialog.GetResult()?.GetDisplayName(SIGDN_FILESYSPATH)?)))
    }
}

pub fn set_low_memory(controller: &ICoreWebView2Controller, low: bool) -> Result<()> {
    unsafe {
        controller
            .CoreWebView2()?
            .cast::<ICoreWebView2_19>()?
            .SetMemoryUsageTargetLevel(if low {
                COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
            } else {
                COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
            })
    }
}

pub fn set_muted(controller: &ICoreWebView2Controller, muted: bool) -> Result<()> {
    unsafe { controller.CoreWebView2()?.cast::<ICoreWebView2_8>()?.SetIsMuted(muted) }
}

/// Local time.
pub fn minute_of_day() -> u16 {
    let now = unsafe { GetLocalTime() };
    now.wHour * 60 + now.wMinute
}

/// Stops the scripts of a hidden page and frees most of its memory. Not while it plays sound.
pub fn pause(controller: &ICoreWebView2Controller) -> Result<()> {
    unsafe {
        let webview = controller.CoreWebView2()?;
        let (mut playing, mut paused) = (BOOL::default(), BOOL::default());
        webview.cast::<ICoreWebView2_8>()?.IsDocumentPlayingAudio(&mut playing)?;
        let webview: ICoreWebView2_3 = webview.cast()?;
        webview.IsSuspended(&mut paused)?;
        if playing.as_bool() || paused.as_bool() {
            return Ok(());
        }
        webview.TrySuspend(&TrySuspendCompletedHandler::create(Box::new(|_result, _done| {
            #[cfg(debug_assertions)]
            eprintln!("[pause] {_result:?} {_done}");
            Ok(())
        })))
    }
}

/// Pages are square windows of their own, so CSS cannot round them or show anything above them.
/// `hole`: left, top, right and bottom of the part to leave out, and the radius of its corners.
/// All sizes in physical pixels.
pub fn shape(
    controller: &ICoreWebView2Controller,
    size: (i32, i32),
    radius: i32,
    hole: Option<([i32; 4], i32)>,
) -> Result<()> {
    let mut window = HWND::default();
    unsafe {
        controller.ParentWindow(&mut window)?;
        let region = CreateRoundRectRgn(0, 0, size.0 + 1, size.1 + 1, radius * 2, radius * 2);
        if let Some(([left, top, right, bottom], radius)) = hole {
            let hole = CreateRoundRectRgn(left, top, right + 1, bottom + 1, radius * 2, radius * 2);
            CombineRgn(Some(region), Some(region), Some(hole), RGN_DIFF);
            let _ = DeleteObject(hole.into());
        }
        // Windows owns the region from here on.
        SetWindowRgn(window, Some(region), true);
    }
    Ok(())
}

/// The right-click items that make sense in a chat. Back, Refresh, Print, Inspect and the like go.
const MENU_ITEMS: [&str; 10] = [
    "undo",
    "redo",
    "cut",
    "copy",
    "paste",
    "pasteAndMatchStyle",
    "selectAll",
    "copyLinkLocation",
    "copyImage",
    "saveImageAs",
];

/// Websites have pages to go back to, and no other place for these buttons.
const SITE_ITEMS: [&str; 3] = ["back", "forward", "reload"];

/// Trims the browser's right-click menu to `MENU_ITEMS`, or shows none if nothing is left.
pub fn trim_context_menu(controller: &ICoreWebView2Controller, site: bool) -> Result<()> {
    let handler = ContextMenuRequestedEventHandler::create(Box::new(move |_, args| {
        let Some(args) = args else { return Ok(()) };
        unsafe {
            let items = args.MenuItems()?;
            let mut count = 0;
            items.Count(&mut count)?;
            // From the last item up: a separator stays only between two kept items.
            let (mut kept, mut separator) = (0, None);
            for i in (0..count).rev() {
                let item = items.GetValueAtIndex(i)?;
                let mut kind = COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND::default();
                item.Kind(&mut kind)?;
                let mut name = PWSTR::null();
                item.Name(&mut name)?;
                let name = take_pwstr(name);
                if kind == COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND_SEPARATOR {
                    items.RemoveValueAtIndex(i)?;
                    if kept > 0 {
                        separator = Some(item);
                    }
                } else if MENU_ITEMS.contains(&name.as_str()) || (site && SITE_ITEMS.contains(&name.as_str())) {
                    if let Some(separator) = separator.take() {
                        items.InsertValueAtIndex(i + 1, &separator)?;
                    }
                    kept += 1;
                } else {
                    items.RemoveValueAtIndex(i)?;
                }
            }
            #[cfg(debug_assertions)]
            eprintln!("[menu] kept {kept} of {count}");
            args.SetHandled(kept == 0)
        }
    }));
    let mut token = 0;
    unsafe {
        controller
            .CoreWebView2()?
            .cast::<ICoreWebView2_11>()?
            .add_ContextMenuRequested(&handler, &mut token)
    }
}

/// Puts the marked text of a page into the to-do list: an item in the right-click menu, and Ctrl+Shift+A
/// because pages like Telegram show a menu of their own. Call it after `trim_context_menu`, which would remove the item.
pub fn hook_tasks(controller: &ICoreWebView2Controller, app: AppHandle) -> Result<()> {
    let marked = Rc::new(RefCell::new(String::new()));
    let mut token = 0;
    unsafe {
        let webview = controller.CoreWebView2()?;
        let environment: ICoreWebView2Environment9 = webview.cast::<ICoreWebView2_2>()?.Environment()?.cast()?;
        let label = w!("Thêm vào việc cần làm");
        let item = environment.CreateContextMenuItem(label, None, COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND_COMMAND)?;
        let (text, handle) = (marked.clone(), app.clone());
        let selected = CustomItemSelectedEventHandler::create(Box::new(move |_, _| {
            crate::add_task(&handle, &text.borrow());
            Ok(())
        }));
        item.add_CustomItemSelected(&selected, &mut token)?;
        let menu = ContextMenuRequestedEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else { return Ok(()) };
            let target = args.ContextMenuTarget()?;
            let mut any = BOOL::default();
            target.HasSelection(&mut any)?;
            if any.as_bool() {
                let mut text = PWSTR::null();
                target.SelectionText(&mut text)?;
                marked.replace(take_pwstr(text));
                let items = args.MenuItems()?;
                let mut count = 0;
                items.Count(&mut count)?;
                items.InsertValueAtIndex(count, &item)?;
            }
            Ok(())
        }));
        webview.cast::<ICoreWebView2_11>()?.add_ContextMenuRequested(&menu, &mut token)?;

        let keys = AcceleratorKeyPressedEventHandler::create(Box::new(move |controller, args| {
            let (Some(controller), Some(args)) = (controller, args) else { return Ok(()) };
            let (mut kind, mut key) = (COREWEBVIEW2_KEY_EVENT_KIND::default(), 0);
            args.KeyEventKind(&mut kind)?;
            args.VirtualKey(&mut key)?;
            let down = |key| GetKeyState(key) < 0;
            if kind != COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN || key != u32::from(VK_A.0)
                || !down(VK_CONTROL.0.into()) || !down(VK_SHIFT.0.into())
            {
                return Ok(());
            }
            args.SetHandled(true)?;
            let app = app.clone();
            let read = ExecuteScriptCompletedHandler::create(Box::new(move |result, json| {
                result?;
                crate::add_task(&app, &serde_json::from_str::<String>(&json).unwrap_or_default());
                Ok(())
            }));
            controller.CoreWebView2()?.ExecuteScript(w!("getSelection().toString()"), &read)
        }));
        controller.add_AcceleratorKeyPressed(&keys, &mut token)
    }
}

/// Keeps the website's own icon in the account. Many sites start on a login page elsewhere, so an icon
/// from there is only used until the first one of the site itself. After that one we stop looking:
/// some sites change their icon every second to draw attention.
pub fn watch_icon(controller: &ICoreWebView2Controller, app: AppHandle, account: Account) -> Result<()> {
    let done = Rc::new(Cell::new(false));
    let handler = FaviconChangedEventHandler::create(Box::new(move |webview, _| {
        let Some(webview) = webview.filter(|_| !done.get()) else { return Ok(()) };
        let mut source = PWSTR::null();
        unsafe { webview.Source(&mut source)? };
        let source = Url::parse(&take_pwstr(source)).ok();
        let own = source.is_some_and(|url| url.host_str().is_some_and(|host| account.owns(host)));
        let (app, id, done) = (app.clone(), account.id.clone(), done.clone());
        let received = GetFaviconCompletedHandler::create(Box::new(move |result, stream| {
            result?;
            let Some(png) = stream.map(|s| read(&s)).transpose()?.filter(|png| !png.is_empty()) else {
                return Ok(()); // the page has no icon, or not yet
            };
            let base64 = CryptographicBuffer::EncodeToBase64String(&CryptographicBuffer::CreateFromByteArray(&png)?)?;
            done.set(done.get() || own);
            crate::set_icon(&app, &id, format!("data:image/png;base64,{base64}"), own);
            Ok(())
        }));
        unsafe {
            webview
                .cast::<ICoreWebView2_15>()?
                .GetFavicon(COREWEBVIEW2_FAVICON_IMAGE_FORMAT_PNG, &received)
        }
    }));
    let mut token = 0;
    unsafe {
        controller
            .CoreWebView2()?
            .cast::<ICoreWebView2_15>()?
            .add_FaviconChanged(&handler, &mut token)
    }
}

fn read(stream: &IStream) -> Result<Vec<u8>> {
    let (mut all, mut part) = (Vec::new(), [0u8; 4096]);
    loop {
        let mut count = 0;
        unsafe { stream.Read(part.as_mut_ptr().cast(), part.len() as u32, Some(&mut count)) }.ok()?;
        if count == 0 {
            return Ok(all);
        }
        all.extend_from_slice(&part[..count as usize]);
    }
}

thread_local! {
    // The page's notifications, kept on the UI thread so a click can be passed back to the page.
    static SHOWN: RefCell<BTreeMap<u32, ICoreWebView2Notification>> = RefCell::default();
}

/// Shows the page's notifications as our own, naming the account they came from.
pub fn hook_notifications(
    controller: &ICoreWebView2Controller,
    app: AppHandle,
    account: Account,
) -> Result<()> {
    let handler = NotificationReceivedEventHandler::create(Box::new(move |_, args| {
        let Some(args) = args else { return Ok(()) };
        let (notification, title, body) = unsafe {
            let notification = args.Notification()?;
            let (mut title, mut body) = (PWSTR::null(), PWSTR::null());
            notification.Title(&mut title)?;
            notification.Body(&mut body)?;
            (notification, take_pwstr(title), take_pwstr(body))
        };
        #[cfg(debug_assertions)]
        eprintln!("[notification] {:?} {}", account.service, &account.id[..4]);

        static NEXT: AtomicU32 = AtomicU32::new(0);
        let key = NEXT.fetch_add(1, Ordering::Relaxed);
        SHOWN.with_borrow_mut(|shown| {
            shown.insert(key, notification.clone());
            if shown.len() > 50 {
                shown.pop_first();
            }
        });
        let (app, id) = (app.clone(), account.id.clone());
        // Read now, not when the page opened: the account may have been renamed since.
        let name = {
            let store = app.state::<crate::Store>();
            let data = store.data.lock().unwrap();
            data.accounts.iter().find(|a| a.id == id).map(|a| a.name.clone())
        };
        let name = name.unwrap_or_default();
        let at = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |t| t.as_millis() as u64);
        let silent = {
            let store = app.state::<crate::Store>();
            let news = crate::News { key, id: id.clone(), title: title.clone(), body: body.clone(), at, count: 1 };
            store.change_news(&app, |all| crate::add_news(all, news));
            let silent = store.data.lock().unwrap().silent(&id);
            silent
        };
        let from = match account.service {
            Service::Web => name,
            service => format!("{service:?} · {name}"),
        };
        if !silent {
            toast(&title, &body, &from, false, move || open_notification(&app, id.clone(), key))?;
        }
        // Only after ours is up: if it failed, WebView2 still shows its own.
        unsafe {
            args.SetHandled(true)?;
            notification.ReportShown()
        }
    }));
    let mut token = 0;
    unsafe {
        controller
            .CoreWebView2()?
            .cast::<ICoreWebView2_24>()?
            .add_NotificationReceived(&handler, &mut token)
    }
}

/// Opens the account, and tells its page about the click so that it opens the chat.
pub fn open_notification(app: &AppHandle, id: String, key: u32) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let _ = crate::activate(&handle, Some(&id));
        show_window(&handle);
        if let Some(n) = SHOWN.with_borrow_mut(|shown| shown.remove(&key)) {
            let _ = unsafe { n.ReportClicked() };
        }
    });
}

/// `long`: stays for 25 seconds instead of 5.
pub fn toast(title: &str, body: &str, from: &str, long: bool, clicked: impl Fn() + Send + 'static) -> Result<()> {
    let xml = ToastNotificationManager::GetTemplateContent(ToastTemplateType::ToastText04)?;
    let lines = xml.GetElementsByTagName(&HSTRING::from("text"))?;
    for (i, text) in [title, body, from].iter().enumerate() {
        let node = xml.CreateTextNode(&HSTRING::from(*text))?;
        lines.Item(i as u32)?.AppendChild(&node)?;
    }
    if long {
        xml.DocumentElement()?.SetAttribute(&HSTRING::from("duration"), &HSTRING::from("long"))?;
    }
    let toast = ToastNotification::CreateToastNotification(&xml)?;
    toast.Activated(&TypedEventHandler::new(move |_, _| {
        clicked();
        Ok(())
    }))?;
    ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from("MessageNT"))?.Show(&toast)
}
