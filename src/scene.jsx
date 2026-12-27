import React,{useEffect,useRef,useState} from 'react';
import * as THREE from 'three';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
export default function Scene(props){
 const host=useRef(null),state=useRef(props),[failed,setFailed]=useState(false);state.current=props;
 useEffect(()=>{
  if(props.reduced)return;
  let renderer,frame,observer;
  const outer=host.current;
  try{
   const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(37,1,.1,100);camera.position.set(7,4.8,10.8);camera.lookAt(0,.3,0);
   renderer=new THREE.WebGLRenderer({alpha:true,antialias:innerWidth>700,powerPreference:'low-power'});renderer.setPixelRatio(Math.min(devicePixelRatio,innerWidth<700?1.25:1.7));renderer.setClearColor(0x000000,0);renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.5;outer.appendChild(renderer.domElement);
   scene.add(new THREE.HemisphereLight(0xffedcf,0x3c0b22,2.2));const key=new THREE.DirectionalLight(0xffdfac,3);key.position.set(-4,6,5);scene.add(key);const rim=new THREE.PointLight(0xd95478,35,14);rim.position.set(4,1,-2);scene.add(rim);const fill=new THREE.PointLight(0xffc87c,25,12);fill.position.set(0,4,1);scene.add(fill);
   const gold=new THREE.MeshStandardMaterial({color:0xbda171,metalness:.84,roughness:.27}),dark=new THREE.MeshStandardMaterial({color:0x20131c,metalness:.72,roughness:.26}),screen=new THREE.MeshStandardMaterial({color:0x340b20,roughness:.17,metalness:.3,emissive:0x380f21,emissiveIntensity:.6}),ivory=new THREE.MeshStandardMaterial({color:0xf3d9a5,metalness:.4,roughness:.31,emissive:0x6a4018,emissiveIntensity:.55});
   function box(w,h,d,mat,group,x=0,y=0,z=0,r=.04){const m=new THREE.Mesh(new RoundedBoxGeometry(w,h,d,3,r),mat);m.position.set(x,y,z);group.add(m);return m;}
   let laptop=new THREE.Group();scene.add(laptop);laptop.position.set(-1.25,-.4,0);laptop.rotation.y=-.15;
   box(3.8,.16,2.35,gold,laptop,0,0,0,.055);box(3.61,.04,2.16,dark,laptop,0,.095,0,.03);
   let keyboard=new THREE.Group();laptop.add(keyboard);for(let j=0;j<5;j++)for(let i=0;i<13;i++)box(.21,.025,.15,gold,keyboard,-1.48+i*.246,.131,-.73+j*.20,.02);box(.92,.026,.6,gold,laptop,0,.132,.64,.035);
   const lid=new THREE.Group();lid.position.set(0,.13,-1.12);lid.rotation.x=-.19;laptop.add(lid);box(3.78,2.39,.13,gold,lid,0,1.19,0,.07);box(3.61,2.22,.065,dark,lid,0,1.19,.075,.06);box(3.37,1.98,.025,screen,lid,0,1.18,.118,.03);
   box(.98,.61,.04,ivory,lid,0,1.19,.145,.06);box(.66,.034,.04,dark,lid,0,1.29,.177,.01);box(.46,.034,.04,dark,lid,-.10,1.11,.177,.01);
   const phone=new THREE.Group();phone.position.set(2.12,-.08,.72);phone.rotation.set(.02,-.48,-.16);scene.add(phone);
   box(1.12,2.18,.18,gold,phone,0,0,0,.12);box(1.02,2.08,.075,dark,phone,0,0,.085,.1);box(.92,1.92,.028,screen,phone,0,0,.139,.085);box(.42,.068,.03,dark,phone,0,.83,.163,.03);box(.49,.36,.035,ivory,phone,0,.11,.16,.04);box(.31,.028,.04,dark,phone,0,.12,.184,.008);box(.43,.03,.035,ivory,phone,0,-.65,.165,.01);
   let packet=new THREE.Group();scene.add(packet);box(.67,.51,.15,ivory,packet,0,0,0,.045);box(.42,.042,.03,dark,packet,0,.10,.085,.01);box(.29,.04,.03,dark,packet,-.055,-.065,.085,.01);
   const path=new THREE.CubicBezierCurve3(new THREE.Vector3(2.05,1.04,1.1),new THREE.Vector3(1.4,2.85,2.1),new THREE.Vector3(-.45,2.9,1.8),new THREE.Vector3(-1.24,1.62,-.1));
   const line=new THREE.Mesh(new THREE.TubeGeometry(path,50,.018,7,false),new THREE.MeshBasicMaterial({color:0xe8bd7a,transparent:true,opacity:.65}));scene.add(line);
   const particles=[];const pmat=new THREE.MeshBasicMaterial({color:0xd8ad70,transparent:true,opacity:.6});for(let i=0;i<24;i++){let m=new THREE.Mesh(new THREE.SphereGeometry(.018+((i%3)*.008),7,6),pmat);m.position.set(Math.sin(i*14)*3.4,Math.cos(i*5)*1.4+.5,Math.sin(i*2)*1.4);scene.add(m);particles.push(m);}
   let pointerX=0,pointerY=0;const move=e=>{const r=outer.getBoundingClientRect();pointerX=(e.clientX-r.left)/r.width-.5;pointerY=(e.clientY-r.top)/r.height-.5;};outer.addEventListener('pointermove',move);
   const resize=()=>{const w=outer.clientWidth,h=outer.clientHeight;if(w&&h){renderer.setSize(w,h);camera.aspect=w/h;camera.updateProjectionMatrix();}};observer=new ResizeObserver(resize);observer.observe(outer);resize();
   let last=0,start=performance.now(),visible=true;const intersection=new IntersectionObserver(v=>{visible=v[0]?.isIntersecting??true;});intersection.observe(outer);
   const tick=t=>{frame=requestAnimationFrame(tick);if(!visible||document.hidden||t-last<1000/(innerWidth<700?24:40))return;last=t;const s=state.current,sec=(t-start)/1000,position=s.active?(sec*.55)%1:s.completed?1:s.connected?.52:s.selected?.18:.06;const at=s.direction?1-position:position;packet.position.copy(path.getPoint(at));packet.rotation.set(.13,sec*.3,.12);packet.visible=s.selected||s.connected;
   line.visible=s.selected||s.connected;line.material.opacity=s.active?.95:s.connected?.7:.23;laptop.position.y=-.4+Math.sin(sec*1.1)*.035;phone.position.y=-.08+Math.cos(sec*1.1)*.06;phone.rotation.y=-.48+pointerX*.15;laptop.rotation.y=-.15+pointerX*.15;camera.position.x=7+pointerX*.6;camera.position.y=4.8-pointerY*.25;camera.lookAt(0,.3,0);for(let i=0;i<particles.length;i++)particles[i].position.y=Math.cos(i*5+sec*.35)*1.4+.5;renderer.render(scene,camera);};
   frame=requestAnimationFrame(tick);
   return()=>{cancelAnimationFrame(frame);observer.disconnect();intersection.disconnect();outer.removeEventListener('pointermove',move);scene.traverse(obj=>{obj.geometry?.dispose();if(obj.material)obj.material.dispose();});renderer.dispose();renderer.domElement.remove();};
  }catch(e){setFailed(true);try{renderer?.dispose();renderer?.domElement?.remove();}catch{}}
 },[props.reduced]);
 return <div className="three-scene" ref={host} role="img" aria-label="Gold laptop and smartphone connected by a file packet">{(failed||props.reduced)&&<div className="fallback-scene"><div className="fallback-laptop"><div>✦</div></div><span className="fallback-packet">✉</span><div className="fallback-phone"><div>✦</div></div></div>}<div className="scene-caption"><span>●</span>{props.completed?'TRANSFER VERIFIED':props.active?'TRANSFER IN PROGRESS':props.connected?'SECURE CONNECTION':props.selected?'READY TO PAIR':'DEVICE TO DEVICE'}</div></div>;
}
