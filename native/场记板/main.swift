import Metal; import Foundation; import CoreGraphics; import ImageIO; import simd
let a=CommandLine.arguments, N=Int(a[1])!, spp=Int(a[2])!, deg=Float(a[3])!, out=a[4]
let dev=MTLCreateSystemDefaultDevice()!, q=dev.makeCommandQueue()!
let dark=a.count>5
let lib=try! dev.makeLibrary(source:(dark ? "#define DARK 1\n" : "")+String(contentsOfFile:"r.metal",encoding:.utf8),options:nil)
let pipe=try! dev.makeComputePipelineState(function:lib.makeFunction(name:"go")!)
func tex()->MTLTexture{let d=MTLTextureDescriptor.texture2DDescriptor(pixelFormat:.rgba32Float,width:N,height:N,mipmapped:false);d.usage=[.shaderRead,.shaderWrite];d.storageMode = .shared;return dev.makeTexture(descriptor:d)!}
let A=tex(),B=tex()
struct P{var w,h,seed,spp:UInt32;var ang:Float}
let yaw:Float=28 * .pi/180, el:Float=13 * .pi/180, dist:Float=19, tgt=SIMD3<Float>(0.02,2.36,-0.1), fov:Float=0.176
let dir=SIMD3<Float>(sin(yaw)*cos(el),sin(el),cos(yaw)*cos(el)), eye=tgt+dir*dist
let f = -dir, right=normalize(cross(f,SIMD3(0,1,0))), up=cross(right,f)
var cam=[eye,right*fov,up*fov,f]
let step=16
for i in 0..<(spp/step){var p=P(w:UInt32(N),h:UInt32(N),seed:UInt32(i+1),spp:UInt32(step),ang:deg * .pi/180)
 let c=q.makeCommandBuffer()!,e=c.makeComputeCommandEncoder()!;e.setComputePipelineState(pipe);e.setTexture(A,index:0);e.setTexture(B,index:1);e.setBytes(&p,length:MemoryLayout<P>.stride,index:0);e.setBytes(&cam,length:64,index:1)
 e.dispatchThreads(MTLSize(width:N,height:N,depth:1),threadsPerThreadgroup:MTLSize(width:8,height:8,depth:1));e.endEncoding();c.commit();c.waitUntilCompleted();if let x=c.error{print(x)}}
var fa=[SIMD4<Float>](repeating:.zero,count:N*N),fb=fa;let R=MTLRegionMake2D(0,0,N,N)
A.getBytes(&fa,bytesPerRow:N*16,from:R,mipmapLevel:0);B.getBytes(&fb,bytesPerRow:N*16,from:R,mipmapLevel:0)
func tm(_ x:Float)->Float{let v=max(0,x*0.66);let m=(v*(2.51*v+0.03))/(v*(2.43*v+0.59)+0.14);let y=min(1,m);return y<=0.0031308 ? 12.92*y : 1.055*pow(y,1/2.4)-0.055}
var o=[UInt8](repeating:0,count:N*N*4)
for y in 0..<N{for x in 0..<N{let i=y*N+x,s=fa[i],b=fb[i],cov=s.w/b.z
 var sh:Float=b.y>0 ? max(0,1-b.x/b.y) : 0
 let u=Float(x)/Float(N)*2-1,v=Float(y)/Float(N)*2-1;let ex=u/0.98,ey=(v-0.52)/0.46;let fade=max(0,min(1,(1-sqrt(ex*ex+ey*ey))/0.55));sh=max(0,(sh-0.02))*0.5*fade*fade*(3-2*fade)
 let al=cov+(1-cov)*sh
 for k in 0..<3{let c=s.w>0 ? tm(s[k]/s.w) : 0;o[i*4+k]=UInt8(max(0,min(255,(c*cov)*255+Float.random(in:0..<1))))}
 o[i*4+3]=UInt8(max(0,min(255,al*255+Float.random(in:0..<1))));for k in 0..<3{o[i*4+k]=min(o[i*4+k],o[i*4+3])}}}
let ctx=CGContext(data:&o,width:N,height:N,bitsPerComponent:8,bytesPerRow:N*4,space:CGColorSpace(name:CGColorSpace.sRGB)!,bitmapInfo:CGImageAlphaInfo.premultipliedLast.rawValue)!
let d=CGImageDestinationCreateWithURL(URL(fileURLWithPath:out) as CFURL,"public.png" as CFString,1,nil)!;CGImageDestinationAddImage(d,ctx.makeImage()!,nil);CGImageDestinationFinalize(d)
for (x,y) in [(-1.76,2.62),(1.76,2.62),(1.76,0.38),(-1.76,0.38)] as [(Float,Float)]{let w=SIMD3<Float>(x,y,0.24)-eye,z=dot(w,f);print((dot(w,right)/z/fov+1)/2,(1-dot(w,up)/z/fov)/2)}
