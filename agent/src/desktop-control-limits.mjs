// Availability is configuration evidence, not a promise that macOS/Windows
// exposes every protected surface or that event submission completed a task.
export function desktopControlLimits(config){
 return {
  mouseFallback:{enabled:config.enableUiAutomation===true&&config.allowCoordinateClicks===true,reasonCode:!config.enableUiAutomation?'UI_AUTOMATION_DISABLED':config.allowCoordinateClicks?'ENABLED':'COORDINATE_CLICK_DISABLED'},
  keyboard:{effectVerification:'EVENT_DELIVERY_ONLY_UNLESS_TOOL_REPORTS_AN_OBSERVED_EFFECT'},
  screenCapture:{enabled:config.enableScreenCapture===true,maximumInlineBytes:config.maxReadBytes,osPermission:'NOT_PROBED_BY_HEALTH'},
  systemDialogs:{discoveryTool:'ui.system_dialogs',cancelTool:'ui.cancel_system_dialog',osPermission:'CHECK_WITH_DISCOVERY_TOOL',authentication:'HUMAN_REQUIRED',allSystemScreensSupported:false}
 };
}
