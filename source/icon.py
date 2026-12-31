import struct,math,zlib
from pathlib import Path
base=Path('out/PixelLab')
def raster(n):
 def inside(x,y,a,b,w,h,r):
  return max(abs(x-a-w/2)-w/2+r,0)**2+max(abs(y-b-h/2)-h/2+r,0)**2<=r*r
 rows=[]
 for py in range(n):
  row=bytearray([0])
  for px in range(n):
   colors=[]
   for ax in range(3):
    for ay in range(3):
     x=(px+(ax+.5)/3)*100/n;y=(py+(ay+.5)/3)*100/n
     if not inside(x,y,1,1,98,98,21):continue
     col=(32,32,39)
     for i,j in [(0,0),(1,0),(2,0),(0,1),(2,1),(0,2),(1,2),(2,2),(0,3)]:
      if inside(x,y,20+21*i,13+19*j,18,16,3):
       col=(255,162-j*20,105-j*10) if i!=2 or j!=2 else (249,98,74)
     colors.append(col)
   row.extend([round(sum(v)/len(colors)) for v in zip(*colors)]+[round(len(colors)*255/9)] if colors else [0,0,0,0])
  rows.append(row)
 chunk=lambda key,data:struct.pack('>I',len(data))+key+data+struct.pack('>I',zlib.crc32(key+data))
 return bytes.fromhex('89504E470D0A1A0A')+chunk(b'IHDR',struct.pack('>IIBBBBB',n,n,8,6,0,0,0))+chunk(b'IDAT',zlib.compress(b''.join(rows),9))+chunk(b'IEND',b'')
sizes=[16,24,32,48,64,128,256]
head=struct.pack('<HHH',0,1,len(sizes));data=b''
for n in sizes:
 x=raster(n)
 if n==128:(base/'app/logo.png').write_bytes(x)
 head+=struct.pack('<4BHHII',n%256,n%256,0,0,1,32,len(x),6+16*len(sizes)+len(data));data+=x
Path('pixel.ico').write_bytes(head+data)

