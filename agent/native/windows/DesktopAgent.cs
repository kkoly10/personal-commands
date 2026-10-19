using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Web.Script.Serialization;
using System.Windows.Automation;
using System.Windows.Forms;

// Independent Personal Commands provider. Uses documented Windows APIs; no
// dependency on a particular chat application or another vendor's UI runtime.
public static class DesktopAgent {
 static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 4000000, RecursionLimit = 64 };
 [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
 [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h,StringBuilder text,int length);
 [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc proc,IntPtr param);
 delegate bool EnumProc(IntPtr h,IntPtr p);
 [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
 [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
 [DllImport("user32.dll")] static extern bool AttachThreadInput(uint from,uint to,bool attach);
 [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
 [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h,int mode);
 [StructLayout(LayoutKind.Sequential)] struct POINT { public int x,y; }
 [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(POINT point);
 [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h,uint flags);
 [DllImport("user32.dll",SetLastError=true)] static extern uint SendInput(uint count,INPUT[] inputs,int size);
 [DllImport("user32.dll",SetLastError=true)] static extern IntPtr OpenInputDesktop(uint flags,bool inherit,uint access);
 [DllImport("user32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool GetUserObjectInformation(IntPtr h,int index,StringBuilder data,int size,out int needed);
 [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr h);
 [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public INPUTUNION u; }
 [StructLayout(LayoutKind.Explicit)] struct INPUTUNION { [FieldOffset(0)]public MOUSEINPUT mi;[FieldOffset(0)]public KEYBDINPUT ki; }
 [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx,dy;public uint mouseData,dwFlags,time;public UIntPtr extra; }
 [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort vk,scan;public uint flags,time;public UIntPtr extra; }
 static string S(IDictionary<string,object> a,string k,string fallback="") { object x;return a.TryGetValue(k,out x)&&x!=null?Convert.ToString(x):fallback; }
 static int N(IDictionary<string,object>a,string k,int fallback) {object x;return a.TryGetValue(k,out x)?Convert.ToInt32(x):fallback;}
 static bool B(IDictionary<string,object>a,string k) {object x;return a.TryGetValue(k,out x)&&Convert.ToBoolean(x);}
 static string Cut(string s,int n=2000){return s==null?"":s.Length>n?s.Substring(0,n):s;}
 static Exception Fail(string code){return new InvalidOperationException(code);}
 static void Desktop(){var h=OpenInputDesktop(0,false,1);if(h==IntPtr.Zero)throw Fail("WINDOWS_DESKTOP_UNAVAILABLE");try{int needed;var name=new StringBuilder(256);if(!GetUserObjectInformation(h,2,name,512,out needed)||name.ToString()!="Default")throw Fail("WINDOWS_DESKTOP_UNAVAILABLE");}finally{CloseDesktop(h);}}
 static string Title(IntPtr h){var b=new StringBuilder(4096);GetWindowText(h,b,b.Capacity);return b.ToString();}
 static string App(IntPtr h){uint pid;GetWindowThreadProcessId(h,out pid);return Process.GetProcessById((int)pid).ProcessName+".exe";}
 static bool SameApp(string actual,string expected){return string.Equals(actual,expected,StringComparison.OrdinalIgnoreCase)||string.Equals(actual,System.IO.Path.GetFileName(expected),StringComparison.OrdinalIgnoreCase)||string.Equals(actual,expected+".exe",StringComparison.OrdinalIgnoreCase);}
 static Dictionary<string,object> Window(IntPtr h){uint pid;GetWindowThreadProcessId(h,out pid);return new Dictionary<string,object>{{"app",App(h)},{"pid",(int)pid},{"window",Title(h)},{"windowNumber",h.ToInt64()},{"provider","windows-uia"}};}
 static IntPtr Target(IDictionary<string,object>a,bool require=true){Desktop();var h=GetForegroundWindow();if(h==IntPtr.Zero)throw Fail("WINDOW_UNAVAILABLE");var app=S(a,"expectedApp");if(require&&app=="")throw Fail("TARGET_REQUIRED");if(app!=""&&!SameApp(App(h),app))throw Fail("TARGET_MISMATCH");if(S(a,"expectedWindow")!=""&&!Title(h).Contains(S(a,"expectedWindow")))throw Fail("TARGET_MISMATCH");uint pid;GetWindowThreadProcessId(h,out pid);object expected;if(a.TryGetValue("expectedPid",out expected)&&Convert.ToUInt32(expected)!=pid)throw Fail("TARGET_REPLACED");if(a.TryGetValue("expectedWindowNumber",out expected)&&Convert.ToInt64(expected)!=h.ToInt64())throw Fail("TARGET_REPLACED");return h;}
 static void Still(IntPtr h,IDictionary<string,object>a){if(Target(a)!=h)throw Fail("TARGET_CHANGED");}
 static List<IntPtr> Windows(){var list=new List<IntPtr>();EnumWindows((h,p)=>{if(IsWindowVisible(h)&&Title(h).Length>0){try{App(h);list.Add(h);}catch{}}return true;},IntPtr.Zero);return list;}
 static bool WindowMatches(IntPtr h,IDictionary<string,object>a){uint pid;GetWindowThreadProcessId(h,out pid);object expected;if(a.TryGetValue("expectedPid",out expected)&&Convert.ToUInt32(expected)!=pid)return false;if(a.TryGetValue("expectedWindowNumber",out expected)&&Convert.ToInt64(expected)!=h.ToInt64())return false;return S(a,"expectedWindow")==""||Title(h).Contains(S(a,"expectedWindow"));}
 static void Foreground(IntPtr target){
  ShowWindow(target,9);SetForegroundWindow(target);if(GetForegroundWindow()==target)return;
  uint ignored;var current=GetCurrentThreadId();var foreground=GetWindowThreadProcessId(GetForegroundWindow(),out ignored);var attached=current!=foreground&&foreground!=0&&AttachThreadInput(current,foreground,true);
  try{BringWindowToTop(target);SetForegroundWindow(target);try{AutomationElement.FromHandle(target).SetFocus();}catch{}System.Threading.Thread.Sleep(100);}
  finally{if(attached)AttachThreadInput(current,foreground,false);}
  if(GetForegroundWindow()!=target)throw Fail("FOREGROUND_NOT_ACQUIRED");
 }
 static string Role(AutomationElement e){return e.Current.ControlType.ProgrammaticName.Replace("ControlType.","");}
 static string RoleAlias(string role){switch(role){case "AXButton":return "Button";case "AXTextField":return "Edit";case "AXTextArea":return "Document";case "AXCheckBox":return "CheckBox";case "AXMenuItem":return "MenuItem";case "AXStaticText":return "Text";default:return role;}}
 static IEnumerable<AutomationElement> Walk(AutomationElement root,int max){var q=new Queue<AutomationElement>();var seen=new HashSet<string>();q.Enqueue(root);int count=0;while(q.Count>0&&count<max){var e=q.Dequeue();string id;try{id=string.Join(".",e.GetRuntimeId());}catch{continue;}if(!seen.Add(id))continue;count++;yield return e;AutomationElement child=null;try{child=TreeWalker.ControlViewWalker.GetFirstChild(e);}catch{}var siblings=new HashSet<string>();while(child!=null&&q.Count<max){try{if(!siblings.Add(string.Join(".",child.GetRuntimeId())))break;q.Enqueue(child);child=TreeWalker.ControlViewWalker.GetNextSibling(child);}catch{break;}}}}
 static bool FocusWithin(AutomationElement focused,IntPtr target){try{var root=AutomationElement.FromHandle(target).GetRuntimeId();for(int i=0;focused!=null&&i<128;i++){if(focused.GetRuntimeId().SequenceEqual(root))return true;focused=TreeWalker.ControlViewWalker.GetParent(focused);}}catch{}return false;}
 static AutomationElement Find(IntPtr h,IDictionary<string,object>a){var name=S(a,"name");var role=RoleAlias(S(a,"role"));var elementId=S(a,"elementId");var matches=Walk(AutomationElement.FromHandle(h),3000).Where(e=>{try{return e.Current.Name==name&&(role==""||Role(e)==role)&&(elementId==""||string.Join(".",e.GetRuntimeId())==elementId)&&!e.Current.IsOffscreen;}catch{return false;}}).Take(2).ToArray();if(matches.Length!=1)throw Fail(matches.Length==0?"ELEMENT_NOT_FOUND":"ELEMENT_AMBIGUOUS");return matches[0];}
 static void Send(List<INPUT> list){if(list.Count==0)return;var n=SendInput((uint)list.Count,list.ToArray(),Marshal.SizeOf(typeof(INPUT)));if(n!=list.Count)throw Fail("INPUT_OUTCOME_UNCERTAIN");}
 static INPUT Key(ushort vk,bool up=false){return new INPUT{type=1,u=new INPUTUNION{ki=new KEYBDINPUT{vk=vk,flags=(uint)(up?2:0)}}};}
 static ushort KeyCode(string key){switch(key.ToLowerInvariant()){case "return":case "enter":return 13;case "tab":return 9;case "escape":case "esc":return 27;case "backspace":return 8;case "delete":return 46;case "space":return 32;case "left":case "leftarrow":return 37;case "up":case "uparrow":return 38;case "right":case "rightarrow":return 39;case "down":case "downarrow":return 40;case "home":return 36;case "end":return 35;case "pageup":case "page_up":return 33;case "pagedown":case "page_down":return 34;}
  int f;if(key.Length>=2&&key[0]=='F'&&int.TryParse(key.Substring(1),out f)&&f>=1&&f<=24)return (ushort)(111+f);if(key.Length==1&&char.IsLetterOrDigit(key[0]))return (ushort)char.ToUpperInvariant(key[0]);throw Fail("KEY_UNSUPPORTED");}
 static ushort Modifier(string key){switch(key){case "command":return 91;case "option":return 18;case "control":return 17;case "shift":return 16;default:throw Fail("MODIFIER_UNSUPPORTED");}}
 static void Shortcut(string key,IEnumerable<string> mods){var input=new List<INPUT>();var m=mods.Select(Modifier).Distinct().ToArray();var vk=KeyCode(key);foreach(var v in m)input.Add(Key(v));input.Add(Key(vk));input.Add(Key(vk,true));foreach(var v in m.Reverse())input.Add(Key(v,true));try{Send(input);}catch{try{var cleanup=new List<INPUT>{Key(vk,true)};foreach(var v in m.Reverse())cleanup.Add(Key(v,true));Send(cleanup);}catch{}throw;}}
 static INPUT Mouse(uint flags,int x=0,int y=0){var b=SystemInformation.VirtualScreen;return new INPUT{type=0,u=new INPUTUNION{mi=new MOUSEINPUT{dx=(int)((long)(x-b.Left)*65535/Math.Max(1,b.Width-1)),dy=(int)((long)(y-b.Top)*65535/Math.Max(1,b.Height-1)),dwFlags=flags}}};}
 static void PointTarget(IntPtr target,int x,int y){if(!SystemInformation.VirtualScreen.Contains(x,y))throw Fail("COORDINATES_OUTSIDE_DESKTOP");var hit=WindowFromPoint(new POINT{x=x,y=y});if(hit==IntPtr.Zero||GetAncestor(hit,2)!=target)throw Fail("COORDINATE_TARGET_MISMATCH");}
 static void Type(string text){var list=new List<INPUT>();foreach(char c in text){list.Add(new INPUT{type=1,u=new INPUTUNION{ki=new KEYBDINPUT{scan=c,flags=4}}});list.Add(new INPUT{type=1,u=new INPUTUNION{ki=new KEYBDINPUT{scan=c,flags=6}}});}Send(list);}
 static object Snapshot(IDictionary<string,object>a){var h=Target(a,false);var list=new List<object>();int max=Math.Min(1000,Math.Max(1,N(a,"maxElements",300)));foreach(var e in Walk(AutomationElement.FromHandle(h),max)){try{var c=e.Current;var item=new Dictionary<string,object>{{"name",Cut(c.Name)},{"role",Role(e)},{"automationId",Cut(c.AutomationId)},{"runtimeId",string.Join(".",e.GetRuntimeId())},{"elementId",string.Join(".",e.GetRuntimeId())},{"enabled",c.IsEnabled},{"focused",c.HasKeyboardFocus},{"offscreen",c.IsOffscreen},{"password",c.IsPassword}};object pattern;if(B(a,"includeValues")&&!c.IsPassword&&e.TryGetCurrentPattern(ValuePattern.Pattern,out pattern))item["value"]=Cut(((ValuePattern)pattern).Current.Value,10000);list.Add(item);}catch(ElementNotAvailableException){}}var result=Window(h);result["elements"]=list;result["truncated"]=list.Count>=max;return result;}
 static object Execute(IDictionary<string,object>a){string action=S(a,"action");if(action=="contract"){return new { protocolVersion=1,inputSize=Marshal.SizeOf(typeof(INPUT)),pointerSize=IntPtr.Size,provider="windows-uia",unicodeUnits="UTF-16",targetChecks=true };}
 Desktop();
 if(action=="app_list")return new {apps=Windows().Select(Window).ToArray(),provider="windows-uia"};
 if(action=="frontmost")return Window(Target(a,false));
 if(action=="snapshot")return Snapshot(a);
 if(action=="clipboard_read")return new {text=Clipboard.ContainsText()?Clipboard.GetText():""};
 if(action=="clipboard_write"){Clipboard.SetText(S(a,"text")==""?" ":S(a,"text"));if(S(a,"text")=="")Clipboard.Clear();return new {written=true,chars=S(a,"text").Length};}
 if(action=="focus_app"){var app=S(a,"app");var windows=Windows().Where(h=>SameApp(App(h),app)).ToArray();var candidates=windows.Where(h=>WindowMatches(h,a)).ToArray();if(candidates.Length!=1)throw Fail(candidates.Length==0?(windows.Length>0&&(a.ContainsKey("expectedPid")||a.ContainsKey("expectedWindowNumber"))?"TARGET_REPLACED":"APP_NOT_RUNNING"):"WINDOW_AMBIGUOUS");Foreground(candidates[0]);if(!WindowMatches(candidates[0],a))throw Fail("TARGET_REPLACED");return Window(candidates[0]);}
 if(action=="open"){var app=S(a,"app");if(string.IsNullOrWhiteSpace(app)||app.IndexOfAny(new[]{'\0','\r','\n'})>=0)throw Fail("APP_INVALID");var p=Process.Start(new ProcessStartInfo(app){UseShellExecute=true});return new {opened=true,app=app,pid=p==null?(int?)null:p.Id,windowVerified=false};}
 if(action=="open_path"){Process.Start(new ProcessStartInfo(S(a,"path")){UseShellExecute=true});return new {opened=true,path=S(a,"path"),windowVerified=false};}
 if(action=="diagnose"||action=="quit"){var app=S(a,"app");var candidates=Windows().Where(h=>SameApp(App(h),app)).ToArray();if(action=="diagnose")return new {app=app,running=candidates.Length>0,windows=candidates.Select(Window).ToArray()};if(candidates.Length!=1)throw Fail(candidates.Length==0?"APP_NOT_RUNNING":"WINDOW_AMBIGUOUS");uint pid;GetWindowThreadProcessId(candidates[0],out pid);bool sent=Process.GetProcessById((int)pid).CloseMainWindow();return new {app=app,quitRequested=sent,confirmedExit=false,pid=pid};}
 var target=Target(a);
 if(action=="press"||action=="focus"||action=="set_text"){var e=Find(target,a);Still(target,a);if(!e.Current.IsEnabled)throw Fail("ELEMENT_DISABLED");object pattern;
  if(action=="focus"){e.SetFocus();return new {focused=e.Current.HasKeyboardFocus,target=Window(target)};}
  if(action=="set_text"){if(e.Current.IsPassword)throw Fail("PASSWORD_CONTROL_UNAVAILABLE");if(!e.TryGetCurrentPattern(ValuePattern.Pattern,out pattern))throw Fail("VALUE_PATTERN_UNAVAILABLE");var v=(ValuePattern)pattern;if(v.Current.IsReadOnly)throw Fail("ELEMENT_READ_ONLY");v.SetValue(S(a,"text"));bool verified=false;for(int i=0;i<20;i++){Still(target,a);if(v.Current.Value==S(a,"text")){verified=true;break;}System.Threading.Thread.Sleep(50);}return new {written=true,verified=verified,target=Window(target)};}
  if(e.TryGetCurrentPattern(InvokePattern.Pattern,out pattern)){((InvokePattern)pattern).Invoke();return new {invoked=true,method="InvokePattern"};}
  if(e.TryGetCurrentPattern(SelectionItemPattern.Pattern,out pattern)){((SelectionItemPattern)pattern).Select();return new {selected=true,method="SelectionItemPattern"};}
  if(e.TryGetCurrentPattern(TogglePattern.Pattern,out pattern)){((TogglePattern)pattern).Toggle();return new {toggled=true,method="TogglePattern"};}
  if(e.TryGetCurrentPattern(ExpandCollapsePattern.Pattern,out pattern)){((ExpandCollapsePattern)pattern).Expand();return new {expanded=true,method="ExpandCollapsePattern"};}
  throw Fail("ELEMENT_ACTION_UNAVAILABLE");
 }
 if(action=="type"){var focused=AutomationElement.FocusedElement;if(focused==null||!FocusWithin(focused,target))throw Fail("FOCUS_TARGET_MISMATCH");if(focused.Current.IsPassword)throw Fail("PASSWORD_CONTROL_UNAVAILABLE");Still(target,a);Type(S(a,"text"));return new {typed=true,chars=S(a,"text").Length,executionVerified=false,target=Window(target)};}
 if(action=="key"){object m;var mods=a.TryGetValue("modifiers",out m)?((IEnumerable)m).Cast<object>().Select(Convert.ToString):new string[0];Still(target,a);Shortcut(S(a,"key"),mods);return new {sent=true,executionVerified=false,target=Window(target)};}
 if(action=="click_coordinates"){int x=N(a,"x",int.MinValue),y=N(a,"y",int.MinValue);PointTarget(target,x,y);Still(target,a);string button=S(a,"button","left");uint down=button=="left"?2u:button=="right"?8u:button=="middle"?32u:0u;if(down==0)throw Fail("MOUSE_BUTTON_INVALID");uint up=down*2;int count=Math.Min(2,Math.Max(1,N(a,"clickCount",1)));Send(new List<INPUT>{Mouse(0xC001,x,y)});object drag;bool dragging=a.TryGetValue("dragTo",out drag);if(dragging){var end=(IDictionary<string,object>)drag;int endX=N(end,"x",int.MinValue),endY=N(end,"y",int.MinValue);PointTarget(target,endX,endY);try{Send(new List<INPUT>{Mouse(down)});for(int i=1;i<=12;i++){Still(target,a);Send(new List<INPUT>{Mouse(0xC001,x+(endX-x)*i/12,y+(endY-y)*i/12)});System.Threading.Thread.Sleep(10);}}finally{Send(new List<INPUT>{Mouse(up)});}}else{for(int i=0;i<count;i++){Still(target,a);PointTarget(target,x,y);try{Send(new List<INPUT>{Mouse(down),Mouse(up)});}catch{try{Send(new List<INPUT>{Mouse(up)});}catch{}throw;}}}return new {clicked=!dragging,dragged=dragging,x=x,y=y,executionVerified=false};}
 if(action=="scroll"){var direction=S(a,"direction");int amount=Math.Min(50,Math.Max(1,N(a,"amount",1)));string key=direction=="down"?"Down":direction=="up"?"Up":direction=="page_down"?"PageDown":direction=="page_up"?"PageUp":null;if(key==null)throw Fail("SCROLL_DIRECTION_INVALID");for(int i=0;i<amount;i++){Still(target,a);Shortcut(key,new string[0]);}return new {scrolled=true,amount=amount,executionVerified=false};}
 throw Fail("WINDOWS_ACTION_UNSUPPORTED");
 }
 [STAThread] public static int Main(){try{Console.InputEncoding=Encoding.UTF8;Console.OutputEncoding=new UTF8Encoding(false);string input=Console.In.ReadToEnd();if(input.Length>2000000)throw Fail("INPUT_TOO_LARGE");var args=Json.Deserialize<Dictionary<string,object>>(input);Console.WriteLine(Json.Serialize(Execute(args)));return 0;}catch(Exception e){Console.WriteLine(Json.Serialize(new {error=new {code=e is InvalidOperationException?e.Message:"WINDOWS_NATIVE_FAILED",type=e.GetType().Name}}));return 1;}}
}
