//! The Windows parts Tauri has no API for.

use crate::{show_window, Account};
use std::{
    cell::RefCell,
    collections::BTreeMap,
    sync::atomic::{AtomicU32, Ordering},
};
use tauri::{AppHandle, Url};
use webview2_com::{
    take_pwstr,
    Microsoft::Web::WebView2::Win32::{
        ICoreWebView2Controller, ICoreWebView2Notification, ICoreWebView2_19, ICoreWebView2_24,
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
    },
    NotificationReceivedEventHandler,
};
use windows::{
    core::{w, Interface, Result, HSTRING, PWSTR},
    Foundation::TypedEventHandler,
    Win32::{
        System::Registry::{RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ},
        UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL},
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
        let from = format!("{:?} · {}", account.service, account.name);
        toast(&title, &body, &from, move || {
            let (app, id) = (app.clone(), id.clone());
            let _ = app.clone().run_on_main_thread(move || {
                let _ = crate::activate(&app, Some(&id));
                show_window(&app);
                if let Some(n) = SHOWN.with_borrow_mut(|shown| shown.remove(&key)) {
                    let _ = unsafe { n.ReportClicked() };
                }
            });
        })?;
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

fn toast(title: &str, body: &str, from: &str, clicked: impl Fn() + Send + 'static) -> Result<()> {
    let xml = ToastNotificationManager::GetTemplateContent(ToastTemplateType::ToastText04)?;
    let lines = xml.GetElementsByTagName(&HSTRING::from("text"))?;
    for (i, text) in [title, body, from].iter().enumerate() {
        let node = xml.CreateTextNode(&HSTRING::from(*text))?;
        lines.Item(i as u32)?.AppendChild(&node)?;
    }
    let toast = ToastNotification::CreateToastNotification(&xml)?;
    toast.Activated(&TypedEventHandler::new(move |_, _| {
        clicked();
        Ok(())
    }))?;
    ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from("MessageNT"))?.Show(&toast)
}
