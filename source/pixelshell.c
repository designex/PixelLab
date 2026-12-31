// PixelLab 0.0.28 - Unicode Windows Shell bridge, launched as a GUI process.
// Pickers write a sequence of NUL-terminated UTF-16 paths to an inherited pipe.
#define UNICODE
#define _UNICODE
#define COBJMACROS
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <shellapi.h>
#include <shlobj.h>
#include <shobjidl.h>
static WCHAR title[512],cls[80],argsBuf[32768],directory[32768],explorer[32768];
static SHELLEXECUTEINFOW execInfo;
static const GUID clsOpen={0xdc1c5a9c,0xe88a,0x4dde,{0xa5,0xa1,0x60,0xf8,0x2a,0x20,0xae,0xf7}};
static const GUID iidOpen={0xd57c7288,0xd4ad,0x4768,{0xbe,0x02,0x9d,0x96,0x95,0x32,0xd9,0x60}};
static const GUID iidItem={0x43826d1e,0xe718,0x42ee,{0xbc,0x55,0xa1,0xe2,0x61,0xc3,0x7b,0xfe}};
static HWND appOwner(void){
 HWND w=GetForegroundWindow();
 if(!w||!GetClassNameW(w,cls,80)||lstrcmpW(cls,L"Chrome_WidgetWin_1"))return NULL;
 if(GetWindowTextW(w,title,512)<8)return NULL;
 for(int i=0;title[i]&&i<501;i++){
  if(CompareStringOrdinal(title+i,8,L"PixelLab",8,TRUE)==CSTR_EQUAL)return w;
 }
 return NULL;
}
static BOOL output(PCWSTR s){
 DWORD n=(lstrlenW(s)+1)*2,used;
 const char *p=(const char*)s;
 while(n){if(!WriteFile(GetStdHandle(STD_OUTPUT_HANDLE),p,n,&used,NULL)||!used)return FALSE;n-=used;p+=used;}
 return TRUE;
}
static int picker(HWND parent,int folder,int multi,PCWSTR initial,PCWSTR filter){
 IFileOpenDialog *dlg=NULL;
 HRESULT hr=CoCreateInstance(&clsOpen,NULL,CLSCTX_INPROC_SERVER,&iidOpen,(void**)&dlg);
 if(FAILED(hr))return 21;
 DWORD opts=FOS_FORCEFILESYSTEM|FOS_PATHMUSTEXIST|FOS_NOCHANGEDIR|FOS_DONTADDTORECENT;
 if(folder)opts|=FOS_PICKFOLDERS;else opts|=FOS_FILEMUSTEXIST;
 if(multi)opts|=FOS_ALLOWMULTISELECT;
 hr=IFileOpenDialog_SetOptions(dlg,opts);
 if(FAILED(hr)){IFileOpenDialog_Release(dlg);return 22;}
 IFileOpenDialog_SetTitle(dlg,folder?L"PixelLab · 选择目录":multi?L"PixelLab · 浏览外部模型（可多选）":L"PixelLab · 选择文件");
 if(!folder){
  COMDLG_FILTERSPEC spec={L"PixelLab 模型或组件",filter};
  IFileOpenDialog_SetFileTypes(dlg,1,&spec);
 }
 IShellItem *dir=NULL;
 if(SUCCEEDED(SHCreateItemFromParsingName(initial,NULL,&iidItem,(void**)&dir))){
  IFileOpenDialog_SetFolder(dlg,dir);IShellItem_Release(dir);
 }
 hr=IFileOpenDialog_Show(dlg,parent);
 int result=23;
 if(hr==HRESULT_FROM_WIN32(ERROR_CANCELLED))result=0;
 else if(SUCCEEDED(hr)){
  IShellItemArray *items=NULL;
  if(SUCCEEDED(IFileOpenDialog_GetResults(dlg,&items))){
   DWORD count=0;IShellItemArray_GetCount(items,&count);
   if(count>128)result=25;
   else for(DWORD i=0;i<count;i++){
    IShellItem *item=NULL;PWSTR name=NULL;
    result=24;
    if(FAILED(IShellItemArray_GetItemAt(items,i,&item)))break;
    if(SUCCEEDED(IShellItem_GetDisplayName(item,SIGDN_FILESYSPATH,&name))){
     if(output(name))result=0;CoTaskMemFree(name);
    }
    IShellItem_Release(item);if(result)break;
   }
   IShellItemArray_Release(items);
  }
 }
 IFileOpenDialog_Release(dlg);
 return result;
}
static BOOL openShell(HWND parent,PCWSTR target,PCWSTR params){
 execInfo.cbSize=sizeof(execInfo);
 execInfo.fMask=SEE_MASK_NOASYNC|SEE_MASK_FLAG_NO_UI;
 execInfo.hwnd=parent;execInfo.lpVerb=L"open";execInfo.lpFile=target;
 execInfo.lpParameters=params;execInfo.nShow=SW_SHOWNORMAL;
 return ShellExecuteExW(&execInfo);
}
static int reveal(HWND owner,PCWSTR file,BOOL select){
 DWORD attr=GetFileAttributesW(file);
 if(attr==INVALID_FILE_ATTRIBUTES)return 31;
 if(!!(attr&FILE_ATTRIBUTE_DIRECTORY)==!!select)return 32;
 if(lstrlenW(file)>32720)return 33;
 BOOL ok=FALSE;
 if(select){
  PIDLIST_ABSOLUTE full=NULL;
  if(SUCCEEDED(SHParseDisplayName(file,NULL,&full,0,NULL))){
   PIDLIST_ABSOLUTE folder=ILCloneFull(full);
   if(folder&&ILRemoveLastID(folder)){
    PCUITEMID_CHILD child=ILFindLastID(full);
    ok=SUCCEEDED(SHOpenFolderAndSelectItems(folder,1,&child,0));
   }
   if(folder)ILFree(folder);
   CoTaskMemFree(full);
  }
 }else ok=openShell(owner,file,NULL);
 if(!ok&&GetWindowsDirectoryW(explorer,32740)){
  lstrcatW(explorer,L"\\explorer.exe");
  lstrcpyW(argsBuf,select?L"/select,\"":L"\"");lstrcatW(argsBuf,file);lstrcatW(argsBuf,L"\"");
  ok=openShell(owner,explorer,argsBuf);
 }
 if(!ok&&select){
  lstrcpyW(directory,file);
  for(int i=lstrlenW(directory)-1;i>=0;i--)if(directory[i]==L'\\'){directory[i+1]=0;break;}
  ok=openShell(owner,directory,NULL);
 }
 // Explorer can reuse an existing tab behind a fullscreen Chromium window.
 if(ok&&owner&&GetForegroundWindow()==owner){
  Sleep(230);
  RECT r;MONITORINFO mi;mi.cbSize=sizeof(mi);
  if(GetForegroundWindow()==owner&&GetWindowRect(owner,&r)&&GetMonitorInfoW(MonitorFromWindow(owner,MONITOR_DEFAULTTONEAREST),&mi)&&
   r.left<=mi.rcMonitor.left&&r.top<=mi.rcMonitor.top&&r.right>=mi.rcMonitor.right&&r.bottom>=mi.rcMonitor.bottom)
    ShowWindowAsync(owner,SW_MINIMIZE);
 }
 return ok?0:34;
}
void mainCRTStartup(void){
 SetProcessDPIAware();
 HRESULT co=CoInitializeEx(NULL,COINIT_APARTMENTTHREADED|COINIT_DISABLE_OLE1DDE);
 if(FAILED(co))ExitProcess(20);
 int argc=0,rc=10;LPWSTR *argv=CommandLineToArgvW(GetCommandLineW(),&argc);
 HWND owner=appOwner();
 if(argv&&argc==2&&!lstrcmpW(argv[1],L"maximize")){
  // Only enlarge the active PixelLab app window. Never activate a background window.
  for(int i=0;!owner&&i<14;i++){Sleep(90);owner=appOwner();}
  if(owner&&!IsIconic(owner)&&!IsZoomed(owner))ShowWindowAsync(owner,SW_MAXIMIZE);
  rc=0;
 }
 else if(argv&&argc==3&&!lstrcmpW(argv[1],L"show-file"))rc=reveal(owner,argv[2],TRUE);
 else if(argv&&argc==3&&!lstrcmpW(argv[1],L"open-dir"))rc=reveal(owner,argv[2],FALSE);
 else if(argv&&argc==4&&(!lstrcmpW(argv[1],L"folder")||!lstrcmpW(argv[1],L"file")||!lstrcmpW(argv[1],L"multi")))
  rc=picker(owner,!lstrcmpW(argv[1],L"folder"),!lstrcmpW(argv[1],L"multi"),argv[2],argv[3]);
 if(argv)LocalFree(argv);
 CoUninitialize();ExitProcess(rc);
}
