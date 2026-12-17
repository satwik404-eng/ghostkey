import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'

export type Pose = {pitch:number;roll:number;yaw:number}
const rad=Math.PI/180

export default function TwinScene({pose}: {pose:Pose}) {
  const target=useRef<HTMLDivElement>(null)
  const repaint=useRef<()=>void>(()=>undefined)
  const lastPose=useRef(pose)
  const [fallback,setFallback]=useState(false)
  lastPose.current=pose
  useEffect(()=>{
    const host=target.current
    if(!host)return
    let renderer:THREE.WebGLRenderer
    try {renderer=new THREE.WebGLRenderer({antialias:true,alpha:true,powerPreference:'low-power'})}
    catch{setFallback(true);return}
    const scene=new THREE.Scene()
    const camera=new THREE.PerspectiveCamera(33,1,.1,100)
    camera.position.set(6.5,5.2,8.8)
    camera.lookAt(0,.16,0)
    renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));host.appendChild(renderer.domElement)
    renderer.domElement.setAttribute('aria-hidden','true')
    const board=new THREE.Group()
    scene.add(board)
    scene.add(new THREE.HemisphereLight(0xd2f1ff,0x21414b,2.65))
    const key=new THREE.DirectionalLight(0xe0f8ff,2.4);key.position.set(3,6,2);scene.add(key)
    const copper=new THREE.MeshStandardMaterial({color:0xaa9165,metalness:.55,roughness:.43})
    const main=new THREE.MeshStandardMaterial({color:0x16434a,metalness:.35,roughness:.57})
    const sensor=new THREE.MeshStandardMaterial({color:0x175674,metalness:.22,roughness:.49})
    const chip=new THREE.MeshStandardMaterial({color:0x171d25,roughness:.42})
    const silver=new THREE.MeshStandardMaterial({color:0xa6b6c0,metalness:.45,roughness:.28})
    const silk=new THREE.MeshBasicMaterial({color:0x5d9b9f})
    function box(parent:THREE.Group,w:number,h:number,d:number,x:number,y:number,z:number,material:THREE.Material){
      const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),material)
      mesh.position.set(x,y,z);parent.add(mesh);return mesh
    }
    box(board,2.55,.15,4.25,0,0,0,main)
    box(board,1.47,.13,1.33,0,.16,-.85,silver)
    box(board,1.45,.045,.53,0,.1,-1.61,chip)
    box(board,.64,.15,.55,0,.12,1.94,silver)
    box(board,.44,.09,.55,0,.12,1.95,chip)
    box(board,.48,.09,.48,-.35,.13,.62,chip)
    box(board,.37,.07,.25,.45,.13,1.18,chip)
    const led=new THREE.MeshBasicMaterial({color:0x74edca})
    box(board,.10,.04,.09,.79,.12,1.49,led)
    for(let i=0;i<14;i++){
      for(const x of [-1.09,1.09]){
        box(board,.16,.08,.15,x,.105,-1.71+i*.26,copper)
        box(board,.066,.054,.066,x,.158,-1.71+i*.26,chip)
      }
    }
    for(let i=0;i<7;i++){
      box(board,1.23-i*.10,.014,.025,0,.133,-1.83+i*.055,copper)
      box(board,.021,.014,.52,i*.097-.29,.088,.40,silk)
      box(board,.17,.026,.05,-.52+i*.18,.105,1.37,silver)
    }
    const imu=new THREE.Group();imu.position.set(1.97,.06,-.2);board.add(imu)
    box(imu,1.38,.12,1.19,0,0,0,sensor)
    box(imu,.43,.07,.43,0,.095,.03,chip)
    for(let i=0;i<6;i++) box(imu,.11,.06,.10,-.53+i*.21,.074,.47,copper)
    for(const x of [-.55,.55])box(imu,.16,.025,.16,x,.069,-.45,silver)
    const grid=new THREE.GridHelper(15,30,0x294751,0x172a34);grid.position.y=-1.45;scene.add(grid)
    repaint.current=()=>{
      const size=host.getBoundingClientRect()
      if(!size.width || !size.height)return
      const {pitch,roll,yaw}=lastPose.current
      board.rotation.set(pitch*rad,yaw*rad,roll*rad,'YXZ')
      camera.aspect=size.width/size.height;camera.updateProjectionMatrix()
      const wantedWidth=Math.floor(size.width*renderer.getPixelRatio())
      const wantedHeight=Math.floor(size.height*renderer.getPixelRatio())
      if(renderer.domElement.width!==wantedWidth || renderer.domElement.height!==wantedHeight)
        renderer.setSize(size.width,size.height,false)
      renderer.render(scene,camera)
    }
    const observer=new ResizeObserver(()=>repaint.current());observer.observe(host)
    const contextLost=(e:Event)=>{e.preventDefault();setFallback(true)}
    renderer.domElement.addEventListener('webglcontextlost',contextLost)
    repaint.current()
    return ()=>{
      observer.disconnect();repaint.current=()=>undefined
      renderer.domElement.removeEventListener('webglcontextlost',contextLost)
      scene.traverse(object=>{
        if(object instanceof THREE.Mesh || object instanceof THREE.LineSegments){
          object.geometry.dispose()
          const materials=Array.isArray(object.material) ? object.material : [object.material]
          materials.forEach(m=>m.dispose())
        }
      })
      renderer.dispose();renderer.domElement.remove()
    }
  },[])
  useEffect(()=>repaint.current(),[pose.pitch,pose.roll,pose.yaw])
  return <div className="device-scene" ref={target} role="img" aria-label="Three-dimensional ESP32 development board and MPU6050 sensor model">
    {fallback && <div className="device-fallback"><div>ESP32</div><div>MPU6050</div><span>WebGL unavailable · orientation values remain live</span></div>}
  </div>
}
