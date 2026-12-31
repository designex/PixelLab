#define UNICODE
#define _UNICODE
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0A00
#endif
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <shellapi.h>
#include <shlobj.h>
static WCHAR home[32768],node[32768],cmd[32768],msg[640];
static STARTUPINFOW si;
static PROCESS_INFORMATION pi;
void mainCRTStartup(void){
    DWORD n=GetModuleFileNameW(NULL,home,32768);
    if(!n||n>32600) ExitProcess(2);
    while(n>0 && home[n-1]!=L'\\')n--;
    home[n]=0;
    SetCurrentDirectoryW(home);
    lstrcpyW(node,home);lstrcatW(node,L"runtime\\node.exe");
    lstrcpyW(cmd,L"\"");lstrcatW(cmd,node);
    lstrcatW(cmd,L"\" --expose-gc --use-env-proxy --use-system-ca \"app\\server.cjs\"");
    si.cb=sizeof(si);si.dwFlags=STARTF_USESHOWWINDOW;si.wShowWindow=SW_HIDE;
    if(!CreateProcessW(node,cmd,NULL,NULL,FALSE,CREATE_NO_WINDOW|CREATE_UNICODE_ENVIRONMENT,NULL,home,&si,&pi)){
        MessageBoxW(NULL,L"无法启动本地服务。请完整解压 PixelLab 文件夹，确认 runtime\\node.exe 未被移除。",L"PixelLab",MB_OK|MB_ICONERROR);
        ExitProcess(1);
    }
    CloseHandle(pi.hThread);
    WaitForSingleObject(pi.hProcess,INFINITE);
    DWORD rc=0;GetExitCodeProcess(pi.hProcess,&rc);CloseHandle(pi.hProcess);
    if(rc){
        wsprintfW(msg,L"本地服务异常退出（代码 %lu）。请将整个文件夹解压至可写的本地目录，并检查 data\\startup.log。",rc);
        MessageBoxW(NULL,msg,L"PixelLab",MB_OK|MB_ICONERROR);
    }
    ExitProcess(rc);
}
