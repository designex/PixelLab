// PixelLab model worker. One process owns one persistent sd.cpp context.
// stdin: four little-endian uint32 (source bytes, prompt bytes, negative bytes, flags),
// followed by the three UTF-8 payloads. An empty script requests graceful shutdown.
#include "stable-diffusion.h"
#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
static HANDLE pin,pout,perr;
static HMODULE lib;
static int readall(void *buf,uint32_t n){
 while(n){DWORD count=0;if(!ReadFile(pin,buf,n,&count,NULL)||!count)return 0;buf=(char*)buf+count;n-=count;}return 1;
}
static void emit(HANDLE stream,const char *s){
 DWORD n=lstrlenA(s);while(n){DWORD k=0;if(!WriteFile(stream,s,n,&k,NULL)||!k)return;n-=k;s+=k;}
}
#define sym(name) GetProcAddress(lib,name)
#define allocate(n) HeapAlloc(GetProcessHeap(),HEAP_ZERO_MEMORY,n)
#define discard(p) HeapFree(GetProcessHeap(),0,p)
#define fmt(buf,...) wsprintfA(buf,__VA_ARGS__)
#else
#include <stdio.h>
#include <dlfcn.h>
#include <stdlib.h>
static void* lib;
#define perr stderr
#define pout stdout
#define sym(name) dlsym(lib,name)
#define allocate(n) calloc(n,1)
#define discard(p) free(p)
#define fmt(buf,...) snprintf(buf,sizeof(buf),__VA_ARGS__)
static int readall(void *buf,uint32_t n){return fread(buf,1,n,stdin)==n;}
static void emit(FILE* f,const char* s){fputs(s,f);fflush(f);}
#endif
#define LOAD(name) __typeof__(&name) p_##name=(__typeof__(&name))sym(#name);if(!p_##name){emit(perr,"Missing " #name "\n");return 22;}
static void logger(enum sd_log_level_t level,const char* line,void* opaque){
 if(level>=SD_LOG_INFO && line){emit(perr,line);emit(perr,"\n");}
}
static void progress(const sd_generation_progress_t *v,void *data){
 if(!v||!v->stage||v->total<=0)return;
 char row[128];int end=0;char stage[40];
 while(end<38&&v->stage[end]){stage[end]=v->stage[end];end++;}stage[end]=0;
 fmt(row,"@PL %s %d/%d\n",stage,(int)v->completed,(int)v->total);emit(perr,row);
}
static const char *configured(const char *value,const char *fallback){return value&&*value?value:fallback;}
static int service(void){
#ifdef _WIN32
 pin=GetStdHandle(STD_INPUT_HANDLE);pout=GetStdHandle(STD_OUTPUT_HANDLE);perr=GetStdHandle(STD_ERROR_HANDLE);
 SetErrorMode(SEM_FAILCRITICALERRORS|SEM_NOGPFAULTERRORBOX|SEM_NOOPENFILEERRORBOX);
 SetDefaultDllDirectories(LOAD_LIBRARY_SEARCH_APPLICATION_DIR|LOAD_LIBRARY_SEARCH_SYSTEM32);
 lib=LoadLibraryW(L"stable-diffusion.dll");
 char vr[32]={0},ram[32]={0},batch[32]={0};
 GetEnvironmentVariableA("PL_VRAM",vr,31);GetEnvironmentVariableA("PL_RAM",ram,31);
 GetEnvironmentVariableA("PL_BATCH",batch,31);
#else
 lib=dlopen("libstable-diffusion.so",RTLD_NOW|RTLD_GLOBAL);
 const char *vr=getenv("PL_VRAM"),*ram=getenv("PL_RAM"),*batch=getenv("PL_BATCH");
#endif
 if(!lib){emit(perr,"Could not load stable-diffusion runtime\n");return 21;}
 LOAD(sd_set_log_callback);LOAD(sd_dgl_ctx_create);LOAD(sd_dgl_ctx_free);
 LOAD(sd_dgl_ctx_set);LOAD(sd_dgl_ctx_set_progress_callback);LOAD(sd_dgl_run);
 LOAD(sd_get_last_error);LOAD(sd_dgl_result_free);LOAD(sd_dgl_check_inputs);
 LOAD(sd_dgl_ctx_unload_models);
 p_sd_set_log_callback(logger,NULL,false);
 sd_dgl_ctx_t *ctx=p_sd_dgl_ctx_create();if(!ctx)return 23;
#define OPT(k,v) if(!p_sd_dgl_ctx_set(ctx,k,v)){emit(perr,"Option refused " k "\n");return 24;}
 OPT("max_vram",configured(vr,"-3"));OPT("max_ram",configured(ram,"16"));
 OPT("auto_fit","on");OPT("conditioning_cache_size","2");OPT("enable_mmap","on");
 OPT("batched_cfg",configured(batch,"on"));OPT("embed_metadata","off");
 if(p_sd_dgl_ctx_set_progress_callback(ctx,progress,NULL,NULL)!=SD_STATUS_OK)return 25;
 emit(pout,"PL_READY\n");
 for(;;){
  uint32_t n[4];if(!readall(n,sizeof(n))||n[0]==0)break;
  if(n[0]>512*1024||n[1]>65536||n[2]>65536)return 26;
  char *source=allocate(n[0]+n[1]+n[2]+3);if(!source)return 27;
  char *prompt=source+n[0]+1,*negative=prompt+n[1]+1;
  if(!readall(source,n[0])||!readall(prompt,n[1])||!readall(negative,n[2])){discard(source);break;}
  sd_dgl_input_t inputs[2]={0};
  inputs[0].name="prompt";inputs[0].kind=SD_DGL_INPUT_STRING;inputs[0].value.string=prompt;
  inputs[1].name="negative_prompt";inputs[1].kind=SD_DGL_INPUT_STRING;inputs[1].value.string=negative;
  size_t count=(n[3]&1)?2:0;
  sd_dgl_result_t *result=NULL;
  sd_status_t status=(n[3]&2)?p_sd_dgl_check_inputs(source,inputs,count):p_sd_dgl_run(ctx,source,inputs,count,&result);
  if(status!=SD_STATUS_OK){
   const char* why=p_sd_get_last_error();emit(perr,"[E] ");if(why)emit(perr,why);emit(perr,"\n");
  }
  p_sd_dgl_result_free(result);discard(source);
  emit(pout,status==SD_STATUS_OK?"PL_OK\n":"PL_ERROR\n");
 }
 p_sd_dgl_ctx_unload_models(ctx);p_sd_dgl_ctx_free(ctx);p_sd_set_log_callback(NULL,NULL,false);return 0;
}
#ifdef _WIN32
void mainCRTStartup(void){ExitProcess(service());}
#else
int main(void){return service();}
#endif
