import{C as Eo,V as c,M as ie,T as oe,Q as In,S as ln,a as wt,R as Mo,P as Ao,b as Xt,I as Po,F as Re,c as cn,d as se,W as To,B as je,e as so,f as dn,g as Oe,U as io,h as ke,i as lt,j as re,L as zo,k as pn,l as hn,G as Vt,m as ae,N as un,A as fn,n as Mt,o as ao,p as Ve,q as mn,r as Hn,s as Do,t as Lo,u as Oo,v as ko,w as ro,x as Uo,y as Nn,z as Co,D as Ro,E as Ge,H as $e,J as jo,K as Vo,O as Io,X as Ho,Y as No,Z as Bo,_ as Wo,$ as Fo,a0 as Ko,a1 as xe,a2 as Xe,a3 as Bn,a4 as Yo}from"./side-CKe9zyZC.js";import{W as Go}from"./muscles-Brd44sRx.js";import{J as y,LOAD_OFFSET as Ue,SAMPLE_SIZE as Kt,track as ee,blend as Wn,sample as Ze,JOINT_COUNT as Ee}from"./poseTrack-BQIGe5z8.js";const Fn={type:"change"},yn={type:"start"},lo={type:"end"},Me=new Mo,Kn=new Ao,$o=Math.cos(70*Xt.DEG2RAD),rt=new c,vt=2*Math.PI,Y={NONE:-1,ROTATE:0,DOLLY:1,PAN:2,TOUCH_ROTATE:3,TOUCH_PAN:4,TOUCH_DOLLY_PAN:5,TOUCH_DOLLY_ROTATE:6},qe=1e-6;class Xo extends Eo{constructor(t,e=null){super(t,e),this.state=Y.NONE,this.enabled=!0,this.target=new c,this.cursor=new c,this.minDistance=0,this.maxDistance=1/0,this.minZoom=0,this.maxZoom=1/0,this.minTargetRadius=0,this.maxTargetRadius=1/0,this.minPolarAngle=0,this.maxPolarAngle=Math.PI,this.minAzimuthAngle=-1/0,this.maxAzimuthAngle=1/0,this.enableDamping=!1,this.dampingFactor=.05,this.enableZoom=!0,this.zoomSpeed=1,this.enableRotate=!0,this.rotateSpeed=1,this.enablePan=!0,this.panSpeed=1,this.screenSpacePanning=!0,this.keyPanSpeed=7,this.zoomToCursor=!1,this.autoRotate=!1,this.autoRotateSpeed=2,this.keys={LEFT:"ArrowLeft",UP:"ArrowUp",RIGHT:"ArrowRight",BOTTOM:"ArrowDown"},this.mouseButtons={LEFT:ie.ROTATE,MIDDLE:ie.DOLLY,RIGHT:ie.PAN},this.touches={ONE:oe.ROTATE,TWO:oe.DOLLY_PAN},this.target0=this.target.clone(),this.position0=this.object.position.clone(),this.zoom0=this.object.zoom,this._domElementKeyEvents=null,this._lastPosition=new c,this._lastQuaternion=new In,this._lastTargetPosition=new c,this._quat=new In().setFromUnitVectors(t.up,new c(0,1,0)),this._quatInverse=this._quat.clone().invert(),this._spherical=new ln,this._sphericalDelta=new ln,this._scale=1,this._panOffset=new c,this._rotateStart=new wt,this._rotateEnd=new wt,this._rotateDelta=new wt,this._panStart=new wt,this._panEnd=new wt,this._panDelta=new wt,this._dollyStart=new wt,this._dollyEnd=new wt,this._dollyDelta=new wt,this._dollyDirection=new c,this._mouse=new wt,this._performCursorZoom=!1,this._pointers=[],this._pointerPositions={},this._controlActive=!1,this._onPointerMove=qo.bind(this),this._onPointerDown=Zo.bind(this),this._onPointerUp=Qo.bind(this),this._onContextMenu=is.bind(this),this._onMouseWheel=es.bind(this),this._onKeyDown=ns.bind(this),this._onTouchStart=os.bind(this),this._onTouchMove=ss.bind(this),this._onMouseDown=Jo.bind(this),this._onMouseMove=ts.bind(this),this._interceptControlDown=as.bind(this),this._interceptControlUp=rs.bind(this),this.domElement!==null&&this.connect(),this.update()}connect(){this.domElement.addEventListener("pointerdown",this._onPointerDown),this.domElement.addEventListener("pointercancel",this._onPointerUp),this.domElement.addEventListener("contextmenu",this._onContextMenu),this.domElement.addEventListener("wheel",this._onMouseWheel,{passive:!1}),this.domElement.getRootNode().addEventListener("keydown",this._interceptControlDown,{passive:!0,capture:!0}),this.domElement.style.touchAction="none"}disconnect(){this.domElement.removeEventListener("pointerdown",this._onPointerDown),this.domElement.removeEventListener("pointermove",this._onPointerMove),this.domElement.removeEventListener("pointerup",this._onPointerUp),this.domElement.removeEventListener("pointercancel",this._onPointerUp),this.domElement.removeEventListener("wheel",this._onMouseWheel),this.domElement.removeEventListener("contextmenu",this._onContextMenu),this.stopListenToKeyEvents(),this.domElement.getRootNode().removeEventListener("keydown",this._interceptControlDown,{capture:!0}),this.domElement.style.touchAction="auto"}dispose(){this.disconnect()}getPolarAngle(){return this._spherical.phi}getAzimuthalAngle(){return this._spherical.theta}getDistance(){return this.object.position.distanceTo(this.target)}listenToKeyEvents(t){t.addEventListener("keydown",this._onKeyDown),this._domElementKeyEvents=t}stopListenToKeyEvents(){this._domElementKeyEvents!==null&&(this._domElementKeyEvents.removeEventListener("keydown",this._onKeyDown),this._domElementKeyEvents=null)}saveState(){this.target0.copy(this.target),this.position0.copy(this.object.position),this.zoom0=this.object.zoom}reset(){this.target.copy(this.target0),this.object.position.copy(this.position0),this.object.zoom=this.zoom0,this.object.updateProjectionMatrix(),this.dispatchEvent(Fn),this.update(),this.state=Y.NONE}update(t=null){const e=this.object.position;rt.copy(e).sub(this.target),rt.applyQuaternion(this._quat),this._spherical.setFromVector3(rt),this.autoRotate&&this.state===Y.NONE&&this._rotateLeft(this._getAutoRotationAngle(t)),this.enableDamping?(this._spherical.theta+=this._sphericalDelta.theta*this.dampingFactor,this._spherical.phi+=this._sphericalDelta.phi*this.dampingFactor):(this._spherical.theta+=this._sphericalDelta.theta,this._spherical.phi+=this._sphericalDelta.phi);let s=this.minAzimuthAngle,i=this.maxAzimuthAngle;isFinite(s)&&isFinite(i)&&(s<-Math.PI?s+=vt:s>Math.PI&&(s-=vt),i<-Math.PI?i+=vt:i>Math.PI&&(i-=vt),s<=i?this._spherical.theta=Math.max(s,Math.min(i,this._spherical.theta)):this._spherical.theta=this._spherical.theta>(s+i)/2?Math.max(s,this._spherical.theta):Math.min(i,this._spherical.theta)),this._spherical.phi=Math.max(this.minPolarAngle,Math.min(this.maxPolarAngle,this._spherical.phi)),this._spherical.makeSafe(),this.enableDamping===!0?this.target.addScaledVector(this._panOffset,this.dampingFactor):this.target.add(this._panOffset),this.target.sub(this.cursor),this.target.clampLength(this.minTargetRadius,this.maxTargetRadius),this.target.add(this.cursor);let a=!1;if(this.zoomToCursor&&this._performCursorZoom||this.object.isOrthographicCamera)this._spherical.radius=this._clampDistance(this._spherical.radius);else{const h=this._spherical.radius;this._spherical.radius=this._clampDistance(this._spherical.radius*this._scale),a=h!=this._spherical.radius}if(rt.setFromSpherical(this._spherical),rt.applyQuaternion(this._quatInverse),e.copy(this.target).add(rt),this.object.lookAt(this.target),this.enableDamping===!0?(this._sphericalDelta.theta*=1-this.dampingFactor,this._sphericalDelta.phi*=1-this.dampingFactor,this._panOffset.multiplyScalar(1-this.dampingFactor)):(this._sphericalDelta.set(0,0,0),this._panOffset.set(0,0,0)),this.zoomToCursor&&this._performCursorZoom){let h=null;if(this.object.isPerspectiveCamera){const d=rt.length();h=this._clampDistance(d*this._scale);const w=d-h;this.object.position.addScaledVector(this._dollyDirection,w),this.object.updateMatrixWorld(),a=!!w}else if(this.object.isOrthographicCamera){const d=new c(this._mouse.x,this._mouse.y,0);d.unproject(this.object);const w=this.object.zoom;this.object.zoom=Math.max(this.minZoom,Math.min(this.maxZoom,this.object.zoom/this._scale)),this.object.updateProjectionMatrix(),a=w!==this.object.zoom;const L=new c(this._mouse.x,this._mouse.y,0);L.unproject(this.object),this.object.position.sub(L).add(d),this.object.updateMatrixWorld(),h=rt.length()}else console.warn("WARNING: OrbitControls.js encountered an unknown camera type - zoom to cursor disabled."),this.zoomToCursor=!1;h!==null&&(this.screenSpacePanning?this.target.set(0,0,-1).transformDirection(this.object.matrix).multiplyScalar(h).add(this.object.position):(Me.origin.copy(this.object.position),Me.direction.set(0,0,-1).transformDirection(this.object.matrix),Math.abs(this.object.up.dot(Me.direction))<$o?this.object.lookAt(this.target):(Kn.setFromNormalAndCoplanarPoint(this.object.up,this.target),Me.intersectPlane(Kn,this.target))))}else if(this.object.isOrthographicCamera){const h=this.object.zoom;this.object.zoom=Math.max(this.minZoom,Math.min(this.maxZoom,this.object.zoom/this._scale)),h!==this.object.zoom&&(this.object.updateProjectionMatrix(),a=!0)}return this._scale=1,this._performCursorZoom=!1,a||this._lastPosition.distanceToSquared(this.object.position)>qe||8*(1-this._lastQuaternion.dot(this.object.quaternion))>qe||this._lastTargetPosition.distanceToSquared(this.target)>qe?(this.dispatchEvent(Fn),this._lastPosition.copy(this.object.position),this._lastQuaternion.copy(this.object.quaternion),this._lastTargetPosition.copy(this.target),!0):!1}_getAutoRotationAngle(t){return t!==null?vt/60*this.autoRotateSpeed*t:vt/60/60*this.autoRotateSpeed}_getZoomScale(t){const e=Math.abs(t*.01);return Math.pow(.95,this.zoomSpeed*e)}_rotateLeft(t){this._sphericalDelta.theta-=t}_rotateUp(t){this._sphericalDelta.phi-=t}_panLeft(t,e){rt.setFromMatrixColumn(e,0),rt.multiplyScalar(-t),this._panOffset.add(rt)}_panUp(t,e){this.screenSpacePanning===!0?rt.setFromMatrixColumn(e,1):(rt.setFromMatrixColumn(e,0),rt.crossVectors(this.object.up,rt)),rt.multiplyScalar(t),this._panOffset.add(rt)}_pan(t,e){const s=this.domElement;if(this.object.isPerspectiveCamera){const i=this.object.position;rt.copy(i).sub(this.target);let a=rt.length();a*=Math.tan(this.object.fov/2*Math.PI/180),this._panLeft(2*t*a/s.clientHeight,this.object.matrix),this._panUp(2*e*a/s.clientHeight,this.object.matrix)}else this.object.isOrthographicCamera?(this._panLeft(t*(this.object.right-this.object.left)/this.object.zoom/s.clientWidth,this.object.matrix),this._panUp(e*(this.object.top-this.object.bottom)/this.object.zoom/s.clientHeight,this.object.matrix)):(console.warn("WARNING: OrbitControls.js encountered an unknown camera type - pan disabled."),this.enablePan=!1)}_dollyOut(t){this.object.isPerspectiveCamera||this.object.isOrthographicCamera?this._scale/=t:(console.warn("WARNING: OrbitControls.js encountered an unknown camera type - dolly/zoom disabled."),this.enableZoom=!1)}_dollyIn(t){this.object.isPerspectiveCamera||this.object.isOrthographicCamera?this._scale*=t:(console.warn("WARNING: OrbitControls.js encountered an unknown camera type - dolly/zoom disabled."),this.enableZoom=!1)}_updateZoomParameters(t,e){if(!this.zoomToCursor)return;this._performCursorZoom=!0;const s=this.domElement.getBoundingClientRect(),i=t-s.left,a=e-s.top,h=s.width,d=s.height;this._mouse.x=i/h*2-1,this._mouse.y=-(a/d)*2+1,this._dollyDirection.set(this._mouse.x,this._mouse.y,1).unproject(this.object).sub(this.object.position).normalize()}_clampDistance(t){return Math.max(this.minDistance,Math.min(this.maxDistance,t))}_handleMouseDownRotate(t){this._rotateStart.set(t.clientX,t.clientY)}_handleMouseDownDolly(t){this._updateZoomParameters(t.clientX,t.clientX),this._dollyStart.set(t.clientX,t.clientY)}_handleMouseDownPan(t){this._panStart.set(t.clientX,t.clientY)}_handleMouseMoveRotate(t){this._rotateEnd.set(t.clientX,t.clientY),this._rotateDelta.subVectors(this._rotateEnd,this._rotateStart).multiplyScalar(this.rotateSpeed);const e=this.domElement;this._rotateLeft(vt*this._rotateDelta.x/e.clientHeight),this._rotateUp(vt*this._rotateDelta.y/e.clientHeight),this._rotateStart.copy(this._rotateEnd),this.update()}_handleMouseMoveDolly(t){this._dollyEnd.set(t.clientX,t.clientY),this._dollyDelta.subVectors(this._dollyEnd,this._dollyStart),this._dollyDelta.y>0?this._dollyOut(this._getZoomScale(this._dollyDelta.y)):this._dollyDelta.y<0&&this._dollyIn(this._getZoomScale(this._dollyDelta.y)),this._dollyStart.copy(this._dollyEnd),this.update()}_handleMouseMovePan(t){this._panEnd.set(t.clientX,t.clientY),this._panDelta.subVectors(this._panEnd,this._panStart).multiplyScalar(this.panSpeed),this._pan(this._panDelta.x,this._panDelta.y),this._panStart.copy(this._panEnd),this.update()}_handleMouseWheel(t){this._updateZoomParameters(t.clientX,t.clientY),t.deltaY<0?this._dollyIn(this._getZoomScale(t.deltaY)):t.deltaY>0&&this._dollyOut(this._getZoomScale(t.deltaY)),this.update()}_handleKeyDown(t){let e=!1;switch(t.code){case this.keys.UP:t.ctrlKey||t.metaKey||t.shiftKey?this._rotateUp(vt*this.rotateSpeed/this.domElement.clientHeight):this._pan(0,this.keyPanSpeed),e=!0;break;case this.keys.BOTTOM:t.ctrlKey||t.metaKey||t.shiftKey?this._rotateUp(-vt*this.rotateSpeed/this.domElement.clientHeight):this._pan(0,-this.keyPanSpeed),e=!0;break;case this.keys.LEFT:t.ctrlKey||t.metaKey||t.shiftKey?this._rotateLeft(vt*this.rotateSpeed/this.domElement.clientHeight):this._pan(this.keyPanSpeed,0),e=!0;break;case this.keys.RIGHT:t.ctrlKey||t.metaKey||t.shiftKey?this._rotateLeft(-vt*this.rotateSpeed/this.domElement.clientHeight):this._pan(-this.keyPanSpeed,0),e=!0;break}e&&(t.preventDefault(),this.update())}_handleTouchStartRotate(t){if(this._pointers.length===1)this._rotateStart.set(t.pageX,t.pageY);else{const e=this._getSecondPointerPosition(t),s=.5*(t.pageX+e.x),i=.5*(t.pageY+e.y);this._rotateStart.set(s,i)}}_handleTouchStartPan(t){if(this._pointers.length===1)this._panStart.set(t.pageX,t.pageY);else{const e=this._getSecondPointerPosition(t),s=.5*(t.pageX+e.x),i=.5*(t.pageY+e.y);this._panStart.set(s,i)}}_handleTouchStartDolly(t){const e=this._getSecondPointerPosition(t),s=t.pageX-e.x,i=t.pageY-e.y,a=Math.sqrt(s*s+i*i);this._dollyStart.set(0,a)}_handleTouchStartDollyPan(t){this.enableZoom&&this._handleTouchStartDolly(t),this.enablePan&&this._handleTouchStartPan(t)}_handleTouchStartDollyRotate(t){this.enableZoom&&this._handleTouchStartDolly(t),this.enableRotate&&this._handleTouchStartRotate(t)}_handleTouchMoveRotate(t){if(this._pointers.length==1)this._rotateEnd.set(t.pageX,t.pageY);else{const s=this._getSecondPointerPosition(t),i=.5*(t.pageX+s.x),a=.5*(t.pageY+s.y);this._rotateEnd.set(i,a)}this._rotateDelta.subVectors(this._rotateEnd,this._rotateStart).multiplyScalar(this.rotateSpeed);const e=this.domElement;this._rotateLeft(vt*this._rotateDelta.x/e.clientHeight),this._rotateUp(vt*this._rotateDelta.y/e.clientHeight),this._rotateStart.copy(this._rotateEnd)}_handleTouchMovePan(t){if(this._pointers.length===1)this._panEnd.set(t.pageX,t.pageY);else{const e=this._getSecondPointerPosition(t),s=.5*(t.pageX+e.x),i=.5*(t.pageY+e.y);this._panEnd.set(s,i)}this._panDelta.subVectors(this._panEnd,this._panStart).multiplyScalar(this.panSpeed),this._pan(this._panDelta.x,this._panDelta.y),this._panStart.copy(this._panEnd)}_handleTouchMoveDolly(t){const e=this._getSecondPointerPosition(t),s=t.pageX-e.x,i=t.pageY-e.y,a=Math.sqrt(s*s+i*i);this._dollyEnd.set(0,a),this._dollyDelta.set(0,Math.pow(this._dollyEnd.y/this._dollyStart.y,this.zoomSpeed)),this._dollyOut(this._dollyDelta.y),this._dollyStart.copy(this._dollyEnd);const h=(t.pageX+e.x)*.5,d=(t.pageY+e.y)*.5;this._updateZoomParameters(h,d)}_handleTouchMoveDollyPan(t){this.enableZoom&&this._handleTouchMoveDolly(t),this.enablePan&&this._handleTouchMovePan(t)}_handleTouchMoveDollyRotate(t){this.enableZoom&&this._handleTouchMoveDolly(t),this.enableRotate&&this._handleTouchMoveRotate(t)}_addPointer(t){this._pointers.push(t.pointerId)}_removePointer(t){delete this._pointerPositions[t.pointerId];for(let e=0;e<this._pointers.length;e++)if(this._pointers[e]==t.pointerId){this._pointers.splice(e,1);return}}_isTrackingPointer(t){for(let e=0;e<this._pointers.length;e++)if(this._pointers[e]==t.pointerId)return!0;return!1}_trackPointer(t){let e=this._pointerPositions[t.pointerId];e===void 0&&(e=new wt,this._pointerPositions[t.pointerId]=e),e.set(t.pageX,t.pageY)}_getSecondPointerPosition(t){const e=t.pointerId===this._pointers[0]?this._pointers[1]:this._pointers[0];return this._pointerPositions[e]}_customWheelEvent(t){const e=t.deltaMode,s={clientX:t.clientX,clientY:t.clientY,deltaY:t.deltaY};switch(e){case 1:s.deltaY*=16;break;case 2:s.deltaY*=100;break}return t.ctrlKey&&!this._controlActive&&(s.deltaY*=10),s}}function Zo(n){this.enabled!==!1&&(this._pointers.length===0&&(this.domElement.setPointerCapture(n.pointerId),this.domElement.addEventListener("pointermove",this._onPointerMove),this.domElement.addEventListener("pointerup",this._onPointerUp)),!this._isTrackingPointer(n)&&(this._addPointer(n),n.pointerType==="touch"?this._onTouchStart(n):this._onMouseDown(n)))}function qo(n){this.enabled!==!1&&(n.pointerType==="touch"?this._onTouchMove(n):this._onMouseMove(n))}function Qo(n){switch(this._removePointer(n),this._pointers.length){case 0:this.domElement.releasePointerCapture(n.pointerId),this.domElement.removeEventListener("pointermove",this._onPointerMove),this.domElement.removeEventListener("pointerup",this._onPointerUp),this.dispatchEvent(lo),this.state=Y.NONE;break;case 1:const t=this._pointers[0],e=this._pointerPositions[t];this._onTouchStart({pointerId:t,pageX:e.x,pageY:e.y});break}}function Jo(n){let t;switch(n.button){case 0:t=this.mouseButtons.LEFT;break;case 1:t=this.mouseButtons.MIDDLE;break;case 2:t=this.mouseButtons.RIGHT;break;default:t=-1}switch(t){case ie.DOLLY:if(this.enableZoom===!1)return;this._handleMouseDownDolly(n),this.state=Y.DOLLY;break;case ie.ROTATE:if(n.ctrlKey||n.metaKey||n.shiftKey){if(this.enablePan===!1)return;this._handleMouseDownPan(n),this.state=Y.PAN}else{if(this.enableRotate===!1)return;this._handleMouseDownRotate(n),this.state=Y.ROTATE}break;case ie.PAN:if(n.ctrlKey||n.metaKey||n.shiftKey){if(this.enableRotate===!1)return;this._handleMouseDownRotate(n),this.state=Y.ROTATE}else{if(this.enablePan===!1)return;this._handleMouseDownPan(n),this.state=Y.PAN}break;default:this.state=Y.NONE}this.state!==Y.NONE&&this.dispatchEvent(yn)}function ts(n){switch(this.state){case Y.ROTATE:if(this.enableRotate===!1)return;this._handleMouseMoveRotate(n);break;case Y.DOLLY:if(this.enableZoom===!1)return;this._handleMouseMoveDolly(n);break;case Y.PAN:if(this.enablePan===!1)return;this._handleMouseMovePan(n);break}}function es(n){this.enabled===!1||this.enableZoom===!1||this.state!==Y.NONE||(n.preventDefault(),this.dispatchEvent(yn),this._handleMouseWheel(this._customWheelEvent(n)),this.dispatchEvent(lo))}function ns(n){this.enabled===!1||this.enablePan===!1||this._handleKeyDown(n)}function os(n){switch(this._trackPointer(n),this._pointers.length){case 1:switch(this.touches.ONE){case oe.ROTATE:if(this.enableRotate===!1)return;this._handleTouchStartRotate(n),this.state=Y.TOUCH_ROTATE;break;case oe.PAN:if(this.enablePan===!1)return;this._handleTouchStartPan(n),this.state=Y.TOUCH_PAN;break;default:this.state=Y.NONE}break;case 2:switch(this.touches.TWO){case oe.DOLLY_PAN:if(this.enableZoom===!1&&this.enablePan===!1)return;this._handleTouchStartDollyPan(n),this.state=Y.TOUCH_DOLLY_PAN;break;case oe.DOLLY_ROTATE:if(this.enableZoom===!1&&this.enableRotate===!1)return;this._handleTouchStartDollyRotate(n),this.state=Y.TOUCH_DOLLY_ROTATE;break;default:this.state=Y.NONE}break;default:this.state=Y.NONE}this.state!==Y.NONE&&this.dispatchEvent(yn)}function ss(n){switch(this._trackPointer(n),this.state){case Y.TOUCH_ROTATE:if(this.enableRotate===!1)return;this._handleTouchMoveRotate(n),this.update();break;case Y.TOUCH_PAN:if(this.enablePan===!1)return;this._handleTouchMovePan(n),this.update();break;case Y.TOUCH_DOLLY_PAN:if(this.enableZoom===!1&&this.enablePan===!1)return;this._handleTouchMoveDollyPan(n),this.update();break;case Y.TOUCH_DOLLY_ROTATE:if(this.enableZoom===!1&&this.enableRotate===!1)return;this._handleTouchMoveDollyRotate(n),this.update();break;default:this.state=Y.NONE}}function is(n){this.enabled!==!1&&n.preventDefault()}function as(n){n.key==="Control"&&(this._controlActive=!0,this.domElement.getRootNode().addEventListener("keyup",this._interceptControlUp,{passive:!0,capture:!0}))}function rs(n){n.key==="Control"&&(this._controlActive=!1,this.domElement.getRootNode().removeEventListener("keyup",this._interceptControlUp,{passive:!0,capture:!0}))}const Yn=new je,Ae=new c;class co extends Po{constructor(){super(),this.isLineSegmentsGeometry=!0,this.type="LineSegmentsGeometry";const t=[-1,2,0,1,2,0,-1,1,0,1,1,0,-1,0,0,1,0,0,-1,-1,0,1,-1,0],e=[-1,2,1,2,-1,1,1,1,-1,-1,1,-1,-1,-2,1,-2],s=[0,2,1,2,3,1,2,4,3,4,5,3,4,6,5,6,7,5];this.setIndex(s),this.setAttribute("position",new Re(t,3)),this.setAttribute("uv",new Re(e,2))}applyMatrix4(t){const e=this.attributes.instanceStart,s=this.attributes.instanceEnd;return e!==void 0&&(e.applyMatrix4(t),s.applyMatrix4(t),e.needsUpdate=!0),this.boundingBox!==null&&this.computeBoundingBox(),this.boundingSphere!==null&&this.computeBoundingSphere(),this}setPositions(t){let e;t instanceof Float32Array?e=t:Array.isArray(t)&&(e=new Float32Array(t));const s=new cn(e,6,1);return this.setAttribute("instanceStart",new se(s,3,0)),this.setAttribute("instanceEnd",new se(s,3,3)),this.instanceCount=this.attributes.instanceStart.count,this.computeBoundingBox(),this.computeBoundingSphere(),this}setColors(t){let e;t instanceof Float32Array?e=t:Array.isArray(t)&&(e=new Float32Array(t));const s=new cn(e,6,1);return this.setAttribute("instanceColorStart",new se(s,3,0)),this.setAttribute("instanceColorEnd",new se(s,3,3)),this}fromWireframeGeometry(t){return this.setPositions(t.attributes.position.array),this}fromEdgesGeometry(t){return this.setPositions(t.attributes.position.array),this}fromMesh(t){return this.fromWireframeGeometry(new To(t.geometry)),this}fromLineSegments(t){const e=t.geometry;return this.setPositions(e.attributes.position.array),this}computeBoundingBox(){this.boundingBox===null&&(this.boundingBox=new je);const t=this.attributes.instanceStart,e=this.attributes.instanceEnd;t!==void 0&&e!==void 0&&(this.boundingBox.setFromBufferAttribute(t),Yn.setFromBufferAttribute(e),this.boundingBox.union(Yn))}computeBoundingSphere(){this.boundingSphere===null&&(this.boundingSphere=new so),this.boundingBox===null&&this.computeBoundingBox();const t=this.attributes.instanceStart,e=this.attributes.instanceEnd;if(t!==void 0&&e!==void 0){const s=this.boundingSphere.center;this.boundingBox.getCenter(s);let i=0;for(let a=0,h=t.count;a<h;a++)Ae.fromBufferAttribute(t,a),i=Math.max(i,s.distanceToSquared(Ae)),Ae.fromBufferAttribute(e,a),i=Math.max(i,s.distanceToSquared(Ae));this.boundingSphere.radius=Math.sqrt(i),isNaN(this.boundingSphere.radius)&&console.error("THREE.LineSegmentsGeometry.computeBoundingSphere(): Computed radius is NaN. The instanced position data is likely to have NaN values.",this)}}toJSON(){}applyMatrix(t){return console.warn("THREE.LineSegmentsGeometry: applyMatrix() has been renamed to applyMatrix4()."),this.applyMatrix4(t)}}ke.line={worldUnits:{value:1},linewidth:{value:1},resolution:{value:new wt(1,1)},dashOffset:{value:0},dashScale:{value:1},dashSize:{value:1},gapSize:{value:1}};Oe.line={uniforms:io.merge([ke.common,ke.fog,ke.line]),vertexShader:`
		#include <common>
		#include <color_pars_vertex>
		#include <fog_pars_vertex>
		#include <logdepthbuf_pars_vertex>
		#include <clipping_planes_pars_vertex>

		uniform float linewidth;
		uniform vec2 resolution;

		attribute vec3 instanceStart;
		attribute vec3 instanceEnd;

		attribute vec3 instanceColorStart;
		attribute vec3 instanceColorEnd;

		#ifdef WORLD_UNITS

			varying vec4 worldPos;
			varying vec3 worldStart;
			varying vec3 worldEnd;

			#ifdef USE_DASH

				varying vec2 vUv;

			#endif

		#else

			varying vec2 vUv;

		#endif

		#ifdef USE_DASH

			uniform float dashScale;
			attribute float instanceDistanceStart;
			attribute float instanceDistanceEnd;
			varying float vLineDistance;

		#endif

		void trimSegment( const in vec4 start, inout vec4 end ) {

			// trim end segment so it terminates between the camera plane and the near plane

			// conservative estimate of the near plane
			float a = projectionMatrix[ 2 ][ 2 ]; // 3nd entry in 3th column
			float b = projectionMatrix[ 3 ][ 2 ]; // 3nd entry in 4th column
			float nearEstimate = - 0.5 * b / a;

			float alpha = ( nearEstimate - start.z ) / ( end.z - start.z );

			end.xyz = mix( start.xyz, end.xyz, alpha );

		}

		void main() {

			#ifdef USE_COLOR

				vColor.xyz = ( position.y < 0.5 ) ? instanceColorStart : instanceColorEnd;

			#endif

			#ifdef USE_DASH

				vLineDistance = ( position.y < 0.5 ) ? dashScale * instanceDistanceStart : dashScale * instanceDistanceEnd;
				vUv = uv;

			#endif

			float aspect = resolution.x / resolution.y;

			// camera space
			vec4 start = modelViewMatrix * vec4( instanceStart, 1.0 );
			vec4 end = modelViewMatrix * vec4( instanceEnd, 1.0 );

			#ifdef WORLD_UNITS

				worldStart = start.xyz;
				worldEnd = end.xyz;

			#else

				vUv = uv;

			#endif

			// special case for perspective projection, and segments that terminate either in, or behind, the camera plane
			// clearly the gpu firmware has a way of addressing this issue when projecting into ndc space
			// but we need to perform ndc-space calculations in the shader, so we must address this issue directly
			// perhaps there is a more elegant solution -- WestLangley

			bool perspective = ( projectionMatrix[ 2 ][ 3 ] == - 1.0 ); // 4th entry in the 3rd column

			if ( perspective ) {

				if ( start.z < 0.0 && end.z >= 0.0 ) {

					trimSegment( start, end );

				} else if ( end.z < 0.0 && start.z >= 0.0 ) {

					trimSegment( end, start );

				}

			}

			// clip space
			vec4 clipStart = projectionMatrix * start;
			vec4 clipEnd = projectionMatrix * end;

			// ndc space
			vec3 ndcStart = clipStart.xyz / clipStart.w;
			vec3 ndcEnd = clipEnd.xyz / clipEnd.w;

			// direction
			vec2 dir = ndcEnd.xy - ndcStart.xy;

			// account for clip-space aspect ratio
			dir.x *= aspect;
			dir = normalize( dir );

			#ifdef WORLD_UNITS

				vec3 worldDir = normalize( end.xyz - start.xyz );
				vec3 tmpFwd = normalize( mix( start.xyz, end.xyz, 0.5 ) );
				vec3 worldUp = normalize( cross( worldDir, tmpFwd ) );
				vec3 worldFwd = cross( worldDir, worldUp );
				worldPos = position.y < 0.5 ? start: end;

				// height offset
				float hw = linewidth * 0.5;
				worldPos.xyz += position.x < 0.0 ? hw * worldUp : - hw * worldUp;

				// don't extend the line if we're rendering dashes because we
				// won't be rendering the endcaps
				#ifndef USE_DASH

					// cap extension
					worldPos.xyz += position.y < 0.5 ? - hw * worldDir : hw * worldDir;

					// add width to the box
					worldPos.xyz += worldFwd * hw;

					// endcaps
					if ( position.y > 1.0 || position.y < 0.0 ) {

						worldPos.xyz -= worldFwd * 2.0 * hw;

					}

				#endif

				// project the worldpos
				vec4 clip = projectionMatrix * worldPos;

				// shift the depth of the projected points so the line
				// segments overlap neatly
				vec3 clipPose = ( position.y < 0.5 ) ? ndcStart : ndcEnd;
				clip.z = clipPose.z * clip.w;

			#else

				vec2 offset = vec2( dir.y, - dir.x );
				// undo aspect ratio adjustment
				dir.x /= aspect;
				offset.x /= aspect;

				// sign flip
				if ( position.x < 0.0 ) offset *= - 1.0;

				// endcaps
				if ( position.y < 0.0 ) {

					offset += - dir;

				} else if ( position.y > 1.0 ) {

					offset += dir;

				}

				// adjust for linewidth
				offset *= linewidth;

				// adjust for clip-space to screen-space conversion // maybe resolution should be based on viewport ...
				offset /= resolution.y;

				// select end
				vec4 clip = ( position.y < 0.5 ) ? clipStart : clipEnd;

				// back to clip space
				offset *= clip.w;

				clip.xy += offset;

			#endif

			gl_Position = clip;

			vec4 mvPosition = ( position.y < 0.5 ) ? start : end; // this is an approximation

			#include <logdepthbuf_vertex>
			#include <clipping_planes_vertex>
			#include <fog_vertex>

		}
		`,fragmentShader:`
		uniform vec3 diffuse;
		uniform float opacity;
		uniform float linewidth;

		#ifdef USE_DASH

			uniform float dashOffset;
			uniform float dashSize;
			uniform float gapSize;

		#endif

		varying float vLineDistance;

		#ifdef WORLD_UNITS

			varying vec4 worldPos;
			varying vec3 worldStart;
			varying vec3 worldEnd;

			#ifdef USE_DASH

				varying vec2 vUv;

			#endif

		#else

			varying vec2 vUv;

		#endif

		#include <common>
		#include <color_pars_fragment>
		#include <fog_pars_fragment>
		#include <logdepthbuf_pars_fragment>
		#include <clipping_planes_pars_fragment>

		vec2 closestLineToLine(vec3 p1, vec3 p2, vec3 p3, vec3 p4) {

			float mua;
			float mub;

			vec3 p13 = p1 - p3;
			vec3 p43 = p4 - p3;

			vec3 p21 = p2 - p1;

			float d1343 = dot( p13, p43 );
			float d4321 = dot( p43, p21 );
			float d1321 = dot( p13, p21 );
			float d4343 = dot( p43, p43 );
			float d2121 = dot( p21, p21 );

			float denom = d2121 * d4343 - d4321 * d4321;

			float numer = d1343 * d4321 - d1321 * d4343;

			mua = numer / denom;
			mua = clamp( mua, 0.0, 1.0 );
			mub = ( d1343 + d4321 * ( mua ) ) / d4343;
			mub = clamp( mub, 0.0, 1.0 );

			return vec2( mua, mub );

		}

		void main() {

			#include <clipping_planes_fragment>

			#ifdef USE_DASH

				if ( vUv.y < - 1.0 || vUv.y > 1.0 ) discard; // discard endcaps

				if ( mod( vLineDistance + dashOffset, dashSize + gapSize ) > dashSize ) discard; // todo - FIX

			#endif

			float alpha = opacity;

			#ifdef WORLD_UNITS

				// Find the closest points on the view ray and the line segment
				vec3 rayEnd = normalize( worldPos.xyz ) * 1e5;
				vec3 lineDir = worldEnd - worldStart;
				vec2 params = closestLineToLine( worldStart, worldEnd, vec3( 0.0, 0.0, 0.0 ), rayEnd );

				vec3 p1 = worldStart + lineDir * params.x;
				vec3 p2 = rayEnd * params.y;
				vec3 delta = p1 - p2;
				float len = length( delta );
				float norm = len / linewidth;

				#ifndef USE_DASH

					#ifdef USE_ALPHA_TO_COVERAGE

						float dnorm = fwidth( norm );
						alpha = 1.0 - smoothstep( 0.5 - dnorm, 0.5 + dnorm, norm );

					#else

						if ( norm > 0.5 ) {

							discard;

						}

					#endif

				#endif

			#else

				#ifdef USE_ALPHA_TO_COVERAGE

					// artifacts appear on some hardware if a derivative is taken within a conditional
					float a = vUv.x;
					float b = ( vUv.y > 0.0 ) ? vUv.y - 1.0 : vUv.y + 1.0;
					float len2 = a * a + b * b;
					float dlen = fwidth( len2 );

					if ( abs( vUv.y ) > 1.0 ) {

						alpha = 1.0 - smoothstep( 1.0 - dlen, 1.0 + dlen, len2 );

					}

				#else

					if ( abs( vUv.y ) > 1.0 ) {

						float a = vUv.x;
						float b = ( vUv.y > 0.0 ) ? vUv.y - 1.0 : vUv.y + 1.0;
						float len2 = a * a + b * b;

						if ( len2 > 1.0 ) discard;

					}

				#endif

			#endif

			vec4 diffuseColor = vec4( diffuse, alpha );

			#include <logdepthbuf_fragment>
			#include <color_fragment>

			gl_FragColor = vec4( diffuseColor.rgb, alpha );

			#include <tonemapping_fragment>
			#include <colorspace_fragment>
			#include <fog_fragment>
			#include <premultiplied_alpha_fragment>

		}
		`};class ho extends dn{static get type(){return"LineMaterial"}constructor(t){super({uniforms:io.clone(Oe.line.uniforms),vertexShader:Oe.line.vertexShader,fragmentShader:Oe.line.fragmentShader,clipping:!0}),this.isLineMaterial=!0,this.setValues(t)}get color(){return this.uniforms.diffuse.value}set color(t){this.uniforms.diffuse.value=t}get worldUnits(){return"WORLD_UNITS"in this.defines}set worldUnits(t){t===!0?this.defines.WORLD_UNITS="":delete this.defines.WORLD_UNITS}get linewidth(){return this.uniforms.linewidth.value}set linewidth(t){this.uniforms.linewidth&&(this.uniforms.linewidth.value=t)}get dashed(){return"USE_DASH"in this.defines}set dashed(t){t===!0!==this.dashed&&(this.needsUpdate=!0),t===!0?this.defines.USE_DASH="":delete this.defines.USE_DASH}get dashScale(){return this.uniforms.dashScale.value}set dashScale(t){this.uniforms.dashScale.value=t}get dashSize(){return this.uniforms.dashSize.value}set dashSize(t){this.uniforms.dashSize.value=t}get dashOffset(){return this.uniforms.dashOffset.value}set dashOffset(t){this.uniforms.dashOffset.value=t}get gapSize(){return this.uniforms.gapSize.value}set gapSize(t){this.uniforms.gapSize.value=t}get opacity(){return this.uniforms.opacity.value}set opacity(t){this.uniforms&&(this.uniforms.opacity.value=t)}get resolution(){return this.uniforms.resolution.value}set resolution(t){this.uniforms.resolution.value.copy(t)}get alphaToCoverage(){return"USE_ALPHA_TO_COVERAGE"in this.defines}set alphaToCoverage(t){this.defines&&(t===!0!==this.alphaToCoverage&&(this.needsUpdate=!0),t===!0?this.defines.USE_ALPHA_TO_COVERAGE="":delete this.defines.USE_ALPHA_TO_COVERAGE)}}const Qe=new re,Gn=new c,$n=new c,ht=new re,dt=new re,Ct=new re,Je=new c,tn=new pn,pt=new zo,Xn=new c,Pe=new je,Te=new so,Rt=new re;let jt,$t;function Zn(n,t,e){return Rt.set(0,0,-t,1).applyMatrix4(n.projectionMatrix),Rt.multiplyScalar(1/Rt.w),Rt.x=$t/e.width,Rt.y=$t/e.height,Rt.applyMatrix4(n.projectionMatrixInverse),Rt.multiplyScalar(1/Rt.w),Math.abs(Math.max(Rt.x,Rt.y))}function ls(n,t){const e=n.matrixWorld,s=n.geometry,i=s.attributes.instanceStart,a=s.attributes.instanceEnd,h=Math.min(s.instanceCount,i.count);for(let d=0,w=h;d<w;d++){pt.start.fromBufferAttribute(i,d),pt.end.fromBufferAttribute(a,d),pt.applyMatrix4(e);const L=new c,j=new c;jt.distanceSqToSegment(pt.start,pt.end,j,L),j.distanceTo(L)<$t*.5&&t.push({point:j,pointOnLine:L,distance:jt.origin.distanceTo(j),object:n,face:null,faceIndex:d,uv:null,uv1:null})}}function cs(n,t,e){const s=t.projectionMatrix,a=n.material.resolution,h=n.matrixWorld,d=n.geometry,w=d.attributes.instanceStart,L=d.attributes.instanceEnd,j=Math.min(d.instanceCount,w.count),C=-t.near;jt.at(1,Ct),Ct.w=1,Ct.applyMatrix4(t.matrixWorldInverse),Ct.applyMatrix4(s),Ct.multiplyScalar(1/Ct.w),Ct.x*=a.x/2,Ct.y*=a.y/2,Ct.z=0,Je.copy(Ct),tn.multiplyMatrices(t.matrixWorldInverse,h);for(let V=0,Q=j;V<Q;V++){if(ht.fromBufferAttribute(w,V),dt.fromBufferAttribute(L,V),ht.w=1,dt.w=1,ht.applyMatrix4(tn),dt.applyMatrix4(tn),ht.z>C&&dt.z>C)continue;if(ht.z>C){const p=ht.z-dt.z,b=(ht.z-C)/p;ht.lerp(dt,b)}else if(dt.z>C){const p=dt.z-ht.z,b=(dt.z-C)/p;dt.lerp(ht,b)}ht.applyMatrix4(s),dt.applyMatrix4(s),ht.multiplyScalar(1/ht.w),dt.multiplyScalar(1/dt.w),ht.x*=a.x/2,ht.y*=a.y/2,dt.x*=a.x/2,dt.y*=a.y/2,pt.start.copy(ht),pt.start.z=0,pt.end.copy(dt),pt.end.z=0;const m=pt.closestPointToPointParameter(Je,!0);pt.at(m,Xn);const P=Xt.lerp(ht.z,dt.z,m),z=P>=-1&&P<=1,g=Je.distanceTo(Xn)<$t*.5;if(z&&g){pt.start.fromBufferAttribute(w,V),pt.end.fromBufferAttribute(L,V),pt.start.applyMatrix4(h),pt.end.applyMatrix4(h);const p=new c,b=new c;jt.distanceSqToSegment(pt.start,pt.end,b,p),e.push({point:b,pointOnLine:p,distance:jt.origin.distanceTo(b),object:n,face:null,faceIndex:V,uv:null,uv1:null})}}}class hs extends lt{constructor(t=new co,e=new ho({color:Math.random()*16777215})){super(t,e),this.isLineSegments2=!0,this.type="LineSegments2"}computeLineDistances(){const t=this.geometry,e=t.attributes.instanceStart,s=t.attributes.instanceEnd,i=new Float32Array(2*e.count);for(let h=0,d=0,w=e.count;h<w;h++,d+=2)Gn.fromBufferAttribute(e,h),$n.fromBufferAttribute(s,h),i[d]=d===0?0:i[d-1],i[d+1]=i[d]+Gn.distanceTo($n);const a=new cn(i,2,1);return t.setAttribute("instanceDistanceStart",new se(a,1,0)),t.setAttribute("instanceDistanceEnd",new se(a,1,1)),this}raycast(t,e){const s=this.material.worldUnits,i=t.camera;i===null&&!s&&console.error('LineSegments2: "Raycaster.camera" needs to be set in order to raycast against LineSegments2 while worldUnits is set to false.');const a=t.params.Line2!==void 0&&t.params.Line2.threshold||0;jt=t.ray;const h=this.matrixWorld,d=this.geometry,w=this.material;$t=w.linewidth+a,d.boundingSphere===null&&d.computeBoundingSphere(),Te.copy(d.boundingSphere).applyMatrix4(h);let L;if(s)L=$t*.5;else{const C=Math.max(i.near,Te.distanceToPoint(jt.origin));L=Zn(i,C,w.resolution)}if(Te.radius+=L,jt.intersectsSphere(Te)===!1)return;d.boundingBox===null&&d.computeBoundingBox(),Pe.copy(d.boundingBox).applyMatrix4(h);let j;if(s)j=$t*.5;else{const C=Math.max(i.near,Pe.distanceToPoint(jt.origin));j=Zn(i,C,w.resolution)}Pe.expandByScalar(j),jt.intersectsBox(Pe)!==!1&&(s?ls(this,e):cs(this,i,e))}onBeforeRender(t){const e=this.material.uniforms;e&&e.resolution&&(t.getViewport(Qe),this.material.uniforms.resolution.value.set(Qe.z,Qe.w))}}const qn=new c(0,1,0),ds=`
  varying vec3 vNormal;
  varying vec3 vView;
  varying float vHeight;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vHeight = world.y;
    vec4 view = viewMatrix * world;
    vNormal = normalize(normalMatrix * normal);
    vView = -view.xyz;
    gl_Position = projectionMatrix * view;
  }
`,ps=`
  uniform vec3 color;
  uniform float strength;
  uniform float time;
  varying vec3 vNormal;
  varying vec3 vView;
  varying float vHeight;
  void main() {
    float facing = abs(dot(normalize(vNormal), normalize(vView)));
    float rim = pow(1.0 - facing, 2.1);
    float scan = smoothstep(0.9, 1.0, sin(vHeight * 90.0 - time * 2.4));
    float alpha = strength * (0.075 + rim * 0.85 + scan * (0.055 + rim * 0.14));
    gl_FragColor = vec4(color, min(alpha, 1.0));
    #include <colorspace_fragment>
  }
`,Qn=`
  uniform vec3 color;
  uniform float strength;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    float facing = abs(dot(normalize(vNormal), normalize(vView)));
    float alpha = strength * (0.18 + 0.82 * facing * facing);
    gl_FragColor = vec4(color, min(alpha, 1.0));
    #include <colorspace_fragment>
  }
`;function en(n,t={}){return new dn({vertexShader:ds,fragmentShader:n,uniforms:{color:{value:new Mt},strength:{value:1},time:{value:0}},transparent:!0,depthWrite:!1,...t})}const nn=n=>new ao(n.map(([t,e])=>new wt(e,t)),22),us=[["Hip","Knee",[[-.04,.001],[-.01,.052],[.09,.084],[.3,.082],[.62,.065],[.86,.05],[1,.05],[1.05,.001]]],["Knee","Ankle",[[-.04,.001],[0,.046],[.22,.058],[.45,.047],[.76,.03],[.94,.029],[1.04,.001]]],["Shoulder","Elbow",[[-.04,.001],[.03,.047],[.28,.05],[.58,.042],[.92,.032],[1.04,.001]]],["Elbow","Wrist",[[-.04,.001],[.02,.033],[.2,.039],[.56,.029],[.93,.021],[1.03,.001]]]],fs=[["Hip",.07],["Knee",.052],["Ankle",.031],["Elbow",.033],["Shoulder",.052]],Yt=[[-.08,.02,.035,0],[-.03,.08,.118,0],[.07,.1,.148,0],[.2,.088,.128,.008],[.34,.08,.117,.014],[.5,.096,.138,.022],[.66,.122,.165,.028],[.8,.124,.18,.024],[.91,.098,.188,.012],[.98,.062,.12,.004],[1.05,.02,.035,0]],me=36,Gt=32;function ms(n){const t=Yt[0][0],e=Yt[Yt.length-1][0],s=t+(e-t)*n/me;let i=0;for(;i<Yt.length-2&&Yt[i+1][0]<s;)i+=1;const a=w=>Yt[Math.min(Yt.length-1,Math.max(0,w))],h=(s-a(i)[0])/(a(i+1)[0]-a(i)[0]),d=w=>{const[L,j,C,V]=[a(i-1)[w],a(i)[w],a(i+1)[w],a(i+2)[w]];return .5*(2*j+(C-L)*h+(2*L-5*j+4*C-V)*h*h+(3*j-L-3*C+V)*h*h*h)};return{t:s,depth:Math.max(.004,d(1)),width:Math.max(.004,d(2)),shift:d(3)}}function ys(){const n=new Ve;n.setAttribute("position",new mn(new Float32Array((me+1)*(Gt+1)*3),3));const t=[];for(let e=0;e<me;e+=1)for(let s=0;s<Gt;s+=1){const i=e*(Gt+1)+s,a=i+1,h=i+Gt+1;t.push(i,h,a,a,h,h+1)}return n.setIndex(t),n}const po={quads:{from:"Hip",to:"Knee",a:.08,b:.95,side:"front",off:.033,x:.04,z:.056},hamstrings:{from:"Hip",to:"Knee",a:.16,b:.92,side:"back",off:.033,x:.033,z:.05},glutes:{from:"Hip",to:"Knee",a:-.2,b:.24,side:"back",off:.048,x:.052,z:.064},delts:{from:"Shoulder",to:"Elbow",a:-.16,b:.42,side:"out",off:.01,x:.048,z:.05},biceps:{from:"Shoulder",to:"Elbow",a:.2,b:.95,side:"front",off:.018,x:.029,z:.031},triceps:{from:"Shoulder",to:"Elbow",a:.14,b:.9,side:"back",off:.018,x:.029,z:.031}},uo={chest:[{a:.6,b:.9,front:.1,side:.068,x:.036,z:.068},{a:.6,b:.9,front:.1,side:-.068,x:.036,z:.068}],lowerBack:[{a:.05,b:.5,front:-.055,side:.036,x:.03,z:.032},{a:.05,b:.5,front:-.055,side:-.036,x:.03,z:.032}]};[...Object.keys(po),...Object.keys(uo)];function ws(){const n=en(ps),t=new hn({colorWrite:!1,transparent:!0,depthWrite:!0}),e=new Vt,s=u=>{const M=new lt(u,n),x=new lt(u,t);return x.renderOrder=1,x.frustumCulled=!1,M.renderOrder=2,M.frustumCulled=!1,M.add(x),e.add(M),M},i=[];us.forEach(([u,M,x])=>{const l=nn(x);["n","f"].forEach(W=>i.push({mesh:s(l),from:y[`${W}${u}`],to:y[`${W}${M}`]}))});const a=new ae(1,20,14),h=[];fs.forEach(([u,M])=>{["n","f"].forEach(x=>{const l=s(a);l.scale.setScalar(M),h.push({mesh:l,at:y[`${x}${u}`]})})});const d=s(ys()),w=Array.from({length:me+1},(u,M)=>ms(M)),L=s(new ae(1,30,22));L.scale.set(.12,.138,.106);const j=s(nn([[0,.058],[.5,.046],[1,.05]])),C=["n","f"].map(u=>({mesh:s(a),wrist:y[`${u}Wrist`],tip:y[`${u}Hand`]})),V=["n","f"].map(u=>({mesh:s(a),heel:y[`${u}Heel`],toe:y[`${u}Toe`]})),Q=new Vt,J=nn([[0,.001],[.1,.55],[.32,.94],[.52,1],[.74,.8],[.92,.36],[1,.001]]),m={},P=()=>{const u=new lt(J,null);return u.frustumCulled=!1,Q.add(u),u};Object.entries(po).forEach(([u,M])=>{const x=en(Qn);m[u]={glow:x,items:["n","f"].map(l=>({...M,mesh:P(),from:y[`${l}${M.from}`],to:y[`${l}${M.to}`],out:l==="n"?1:-1}))}}),Object.entries(uo).forEach(([u,M])=>{const x=en(Qn);m[u]={glow:x,onTrunk:!0,items:M.map(l=>({...l,mesh:P()}))}}),Object.values(m).forEach(({glow:u,items:M})=>M.forEach(({mesh:x})=>{x.material=u,x.visible=!1}));let z=1;const g=new c,p=new c,b=new c,k=new c,r=new c,R=new c,nt=new c,O=new c,U=new c,Wt=new pn,E=new c,F=new c,S=new c,B=new c,ut=new c,tt=new c,it=new c,Zt=new c,G=(u,M,x)=>x.fromArray(u,M*3);function Pt(u,M,x){r.copy(M).normalize(),R.copy(x).addScaledVector(r,-x.dot(r)),R.lengthSq()<1e-4&&R.set(1,0,0).addScaledVector(r,-r.x),R.normalize(),k.crossVectors(r,R),u.quaternion.setFromRotationMatrix(Wt.makeBasis(k,r,R))}function It(u,M,x){b.subVectors(x,M);const l=b.length()||1e-4;u.position.copy(M),u.quaternion.setFromUnitVectors(qn,b.divideScalar(l)),u.scale.set(1,l,1)}const ot={l1:.12,l2:.4,d1:new c,d2:new c};function Ot(u,M,x){const l=u*(ot.l1+ot.l2);l<ot.l1?M.copy(E).addScaledVector(ot.d1,l):M.copy(F).addScaledVector(ot.d2,l-ot.l1);const W=Xt.smoothstep(l,ot.l1-.09,ot.l1+.09);x.copy(ot.d1).lerp(ot.d2,W).normalize()}function Ht(u,M){O.copy(tt).lerp(it,Xt.smoothstep(u,.15,.75)),O.addScaledVector(M,-O.dot(M)).normalize(),nt.crossVectors(M,O).normalize()}const ft=new c;function St(){const u=d.geometry.attributes.position;for(let M=0;M<=me;M+=1){const x=w[M];Ot(x.t,U,ft),Ht(x.t,ft),U.addScaledVector(nt,x.shift);for(let l=0;l<=Gt;l+=1){const W=l/Gt*Math.PI*2,q=Math.cos(W)*x.depth,mt=Math.sin(W)*x.width;u.setXYZ(M*(Gt+1)+l,U.x+nt.x*q+O.x*mt,U.y+nt.y*q+O.y*mt,U.z+nt.z*q+O.z*mt)}}u.needsUpdate=!0,d.geometry.computeVertexNormals()}function kt(u){Object.values(m).forEach(({items:M,onTrunk:x})=>{M[0].mesh.visible&&M.forEach(l=>{if(x)Ot(l.a,g,ft),Ht(l.a,ft),g.addScaledVector(nt,l.front).addScaledVector(O,l.side),Ot(l.b,p,ft),Ht(l.b,ft),p.addScaledVector(nt,l.front).addScaledVector(O,l.side),Ht((l.a+l.b)/2,b.subVectors(p,g).normalize()),It(l.mesh,g,p),Pt(l.mesh,b,O);else{G(u,l.from,g),G(u,l.to,p),r.subVectors(p,g).normalize(),k.crossVectors(it,r),k.lengthSq()<.06&&k.copy(Zt).addScaledVector(r,-Zt.dot(r)),k.normalize(),l.side==="back"&&k.negate(),l.side==="out"&&k.copy(it).multiplyScalar(l.out).addScaledVector(r,-l.out*it.dot(r)).normalize();const W=U.copy(k),q=B.copy(g).lerp(p,l.a),mt=ut.copy(g).lerp(p,l.b);q.addScaledVector(W,l.off),mt.addScaledVector(W,l.off),b.subVectors(mt,q);const At=b.length()||1e-4;l.mesh.position.copy(q),r.copy(b).divideScalar(At),R.crossVectors(W,r).normalize(),k.crossVectors(r,R),l.mesh.quaternion.setFromRotationMatrix(Wt.makeBasis(k,r,R))}l.mesh.scale.set(l.x*z,b.subVectors(p,g).length()*(x?1:l.b-l.a),l.z*z)})})}return{group:e,muscles:Q,update(u,M){n.uniforms.time.value=M,i.forEach(({mesh:x,from:l,to:W})=>It(x,G(u,l,g),G(u,W,p))),h.forEach(({mesh:x,at:l})=>G(u,l,x.position)),G(u,y.pelvis,E),G(u,y.waist,F),G(u,y.neck,S),ot.l1=Math.max(.02,ot.d1.subVectors(F,E).length()),ot.d1.normalize(),ot.l2=Math.max(.05,ot.d2.subVectors(S,F).length()),ot.d2.normalize(),G(u,y.nHip,tt).sub(G(u,y.fHip,b)).normalize(),G(u,y.nShoulder,it).sub(G(u,y.fShoulder,b)).normalize(),Zt.crossVectors(ot.d2,it).normalize(),St(),G(u,y.head,p),It(j,S,p),r.subVectors(p,S).normalize().lerp(qn,.3).normalize(),Pt(L,r,it),k.set(1,0,0).applyQuaternion(L.quaternion),L.position.copy(p).addScaledVector(k,.012).addScaledVector(r,-.012),C.forEach(({mesh:x,wrist:l,tip:W})=>{G(u,l,g),G(u,W,p),b.subVectors(p,g);const q=b.length()||1e-4;b.divideScalar(q),Pt(x,b,it),x.position.copy(g).addScaledVector(b,q*.62),x.scale.set(.024,q*.55+.028,.036)}),V.forEach(({mesh:x,heel:l,toe:W})=>{G(u,l,g),G(u,W,p),b.subVectors(p,g);const q=b.length()||1e-4;b.divideScalar(q),Pt(x,b,it),x.position.lerpVectors(g,p,.5),x.position.y+=.022,x.scale.set(.034,q/2+.028,.05)}),kt(u)},setMuscles(u,M,x=1,l=0){z=1+M*(.1+.04*l),Object.entries(m).forEach(([W,{glow:q,items:mt}])=>{const At=x>.02&&u.includes(W);mt.forEach(({mesh:f})=>{f.visible=At}),q.uniforms.strength.value=(.34+M*(.56+.2*l))*x})},setShell(u,M){n.uniforms.color.value.copy(u),n.uniforms.strength.value=M,e.visible=M>.02},setTheme({muscle:u,light:M}){n.blending=M?un:fn,n.needsUpdate=!0,Object.values(m).forEach(({glow:x})=>x.uniforms.color.value.copy(u))}}}const on=new c(0,1,0);function bs(){const n=[[.001,0],[.72,.015],[1,.065],[.66,.15],[.46,.32],[.42,.5],[.46,.68],[.66,.85],[1,.935],[.72,.985],[.001,1]].map(([t,e])=>new wt(t,e));return new ao(n,16)}const gs=[["pelvis","waist",.04,"trunk"],["waist","neck",.03,"trunk"],["neck","head",.026,"trunk"],...["n","f"].flatMap(n=>{const t=i=>`${n}${i}`,e=`${n}Arm`,s=`${n}Leg`;return[["neck",t("Shoulder"),.018,e],[t("Shoulder"),t("Elbow"),.033,e],[t("Elbow"),t("Wrist"),.027,e],[t("Wrist"),t("Hand"),.022,e],[t("Hip"),t("Knee"),.045,s],[t("Knee"),t("Ankle"),.035,s],[t("Ankle"),t("Heel"),.022,s],[t("Heel"),t("Toe"),.022,s],[t("Ankle"),t("Toe"),.016,s]]})],_s=["nHip","nKnee","nAnkle","nShoulder","nElbow","nWrist","fHip","fKnee","fAnkle","fShoulder","fElbow","fWrist"];function vs(n){const t=new Vt,e=.112;for(let i=0;i<7;i+=1){const a=.375-i*.033,h=[.092,.115,.129,.136,.136,.128,.112][i],d=i>=5;[-1,1].forEach(w=>{const L=[[-.012,a,.014],[-.04,a-.006,h*.6],[.018,a-.022,h],[.082,a-.042,h*.72],d?[.095,a-.05,h*.52]:[e,a-.048,.012]].map(([C,V,Q])=>new c(C,V,Q*w)),j=new Lo(L);t.add(new lt(new Oo(j,28,.0062,6),n))})}const s=new lt(new ko(.014,.15,4,10),n);return s.position.set(e,.253,0),s.scale.set(.7,1,1.3),t.add(s),t}function Ss(n){const t=new Vt,e=new lt(new ro(.082,.022,10,32),n);return e.rotation.x=Math.PI/2,e.scale.set(.8,1.22,1),e.position.set(.012,.035,0),t.add(e),t}function xs(n,t){const e=new Vt,s=new lt(new ae(.094,28,20),n);s.scale.set(1.06,1,.9),s.position.y=.012;const i=new lt(new ae(.055,20,14),n);i.scale.set(1,.72,.95),i.position.set(.042,-.064,0),e.add(s,i),[-1,1].forEach(d=>{const w=new lt(new ae(.025,14,12),t);w.position.set(.084,.002,d*.034),e.add(w)});const a=new lt(new Uo(.012,.026,3),t);a.position.set(.099,-.03,0);const h=new lt(new ro(.05,.004,6,24,Math.PI*.8),t);return h.rotation.set(Math.PI/2,0,-Math.PI*.4),h.position.set(.045,-.052,0),e.add(a,h),e}function Jn(){const n=E=>new Do({roughness:.46,metalness:.05,...E}),t={trunk:n(),nArm:n(),nLeg:n(),fArm:n(),fLeg:n(),joint:n({roughness:.3}),knee:n({roughness:.3}),hollow:n({roughness:.9}),weight:n({roughness:.35,metalness:.6}),plate:n({roughness:.55,metalness:.3})},e=new Vt,s=bs(),i=gs.map(([E,F,S,B])=>{const ut=new lt(s,t[B]);return e.add(ut),{mesh:ut,from:y[E],to:y[F],radius:S}}),a=new ae(1,18,14),h=_s.map(E=>{const F=new lt(a,E.includes("Knee")?t.knee:t.joint);return F.scale.setScalar(E.includes("Hip")||E.includes("Knee")||E.includes("Shoulder")?.036:.029),e.add(F),{mesh:F,index:y[E]}}),d=new Hn(.03,.03,.02,14),w=Array.from({length:11},()=>{const E=new lt(d,t.trunk);return e.add(E),E}),L=vs(t.trunk),j=Ss(t.trunk),C=xs(t.trunk,t.hollow);e.add(L,j,C);const V=(E,F,S)=>{const B=new lt(new Hn(F,F,E,16),S);return B.rotation.x=Math.PI/2,B},Q=new Vt;Q.add(V(1.3,.012,t.weight)),[-1,1].forEach(E=>{const F=V(.035,.13,t.plate);F.position.z=E*.55;const S=V(.03,.095,t.plate);S.position.z=E*.59,Q.add(F,S)});const J=[0,1].map(()=>{const E=new Vt;return E.add(V(.24,.012,t.weight)),[-1,1].forEach(F=>{const S=V(.05,.052,t.plate);S.position.z=F*.1,E.add(S)}),E});e.add(Q,...J);const m=new c,P=new c,z=new c,g=new c,p=new c,b=new c,k=new pn,r=(E,F,S)=>S.fromArray(E,F*3);function R(E,F,S){p.copy(F).normalize(),b.copy(S).addScaledVector(p,-S.dot(p)).normalize(),g.crossVectors(p,b),E.quaternion.setFromRotationMatrix(k.makeBasis(g,p,b))}const nt=new c,O=new c,U=new c,Wt=new c(0,0,1);return{root:e,materials:t,update(E,F){i.forEach(({mesh:S,from:B,to:ut,radius:tt})=>{r(E,B,m),r(E,ut,P),z.subVectors(P,m);const it=z.length()||1e-4;S.position.copy(m),S.quaternion.setFromUnitVectors(on,z.divideScalar(it)),S.scale.set(tt,it,tt)}),h.forEach(({mesh:S,index:B})=>r(E,B,S.position)),w.forEach((S,B)=>{const ut=B<3,tt=ut?(B+1)/4:(B-3)/8;r(E,ut?y.pelvis:y.waist,m),r(E,ut?y.waist:y.neck,P),S.position.lerpVectors(m,P,tt),S.quaternion.setFromUnitVectors(on,z.subVectors(P,m).normalize()),S.scale.setScalar(ut?1.12:1-B*.025)}),r(E,y.waist,m),r(E,y.neck,P),nt.subVectors(P,m),r(E,y.nShoulder,O).sub(r(E,y.fShoulder,z)),L.position.copy(m),R(L,nt,O),L.scale.set(1,nt.length()/.4,1),r(E,y.pelvis,j.position),r(E,y.waist,nt).sub(j.position),r(E,y.nHip,U).sub(r(E,y.fHip,z)),R(j,nt,U),r(E,y.head,C.position),nt.subVectors(C.position,P).lerp(on,.25),Math.abs(nt.y)<.6&&nt.subVectors(C.position,P),R(C,nt,O),Q.visible=F==="barbell",Q.visible&&Q.position.fromArray(E,Ue),J.forEach((S,B)=>{S.visible=F==="dumbbells",S.visible&&(S.position.fromArray(E,Ue+B*6),z.fromArray(E,Ue+B*6+3).normalize(),S.quaternion.setFromUnitVectors(Wt,z))})}}}function ne(n){const e=document.createElement("canvas");e.width=128,e.height=128;const s=e.getContext("2d"),i=s.createRadialGradient(128/2,128/2,2,128/2,128/2,128/2);return n.forEach(([a,h])=>i.addColorStop(a,h)),s.fillStyle=i,s.fillRect(0,0,128,128),new Io(e)}function to(n){const t=[],e=[];n((a,h,d)=>{t.push(a,0,h),e.push(1,1,1,d)});const s=new Ve;s.setAttribute("position",new Re(t,3)),s.setAttribute("color",new Re(e,4));const i=new jo({transparent:!0,vertexColors:!0,depthWrite:!1});return new Vo(s,i)}const sn=260;function Es(){const n=new Vt,t=new Vt;t.position.y=-.004;const e=to(P=>{const g=(b,k)=>Math.max(0,1-((b/2.2)**2+(k/1.6)**2)),p=(b,k)=>P(b,k,g(b,k));for(let b=-9;b<=9;b+=1)for(let k=-7;k<7;k+=1)p(b*.25,k*.25),p(b*.25,(k+1)*.25);for(let b=-7;b<=7;b+=1)for(let k=-9;k<9;k+=1)p(k*.25,b*.25),p((k+1)*.25,b*.25)});t.add(e);const s=to(P=>{const z=(g,p,b)=>P(Math.cos(g*Math.PI/180)*p,Math.sin(g*Math.PI/180)*p,b);for(let g=0;g<360;g+=5){const p=g%45===0;z(g,p?.66:.72,p?1:.55),z(g,.76,p?1:.55),z(g,.78,.9),z(g+5,.78,.9),z(g,1.06,.3),z(g+5,1.06,.3)}});t.add(s);const i=new lt(new Nn(1,1),new hn({map:ne([[0,"rgba(0,0,0,0.6)"],[1,"rgba(0,0,0,0)"]]),transparent:!0,depthWrite:!1}));i.rotation.x=-Math.PI/2,i.position.y=.002,t.add(i);const a=new lt(new Nn(2.4,2.4),new hn({map:ne([[0,"rgba(255,255,255,0.55)"],[.55,"rgba(255,255,255,0.12)"],[1,"rgba(255,255,255,0)"]]),transparent:!0,depthWrite:!1}));a.rotation.x=-Math.PI/2,a.position.y=.001,t.add(a),n.add(t);const h=Float32Array.from({length:sn*4},(P,z)=>{const g=Math.sin(z*12.9898+4.1)*43758.5453;return g-Math.floor(g)}),d=new Ve;d.setAttribute("position",new mn(new Float32Array(sn*3),3));const w=ne([[0,"rgba(255,255,255,1)"],[.4,"rgba(255,255,255,0.5)"],[1,"rgba(255,255,255,0)"]]),L=new Co(d,new Ro({size:.022,map:w,transparent:!0,depthWrite:!1,sizeAttenuation:!0}));L.frustumCulled=!1,n.add(L);function j(P){const z=d.attributes.position.array;for(let g=0;g<sn;g+=1){const[p,b,k,r]=h.subarray(g*4,g*4+4),R=(b*2.4+P*(.02+r*.05))%2.4;z[g*3]=(p-.5)*3.6+Math.sin(P*.3+r*9)*.05,z[g*3+1]=R,z[g*3+2]=(k-.5)*3+Math.cos(P*.23+p*7)*.05}d.attributes.position.needsUpdate=!0}j(0);const C=ne([[0,"rgba(255,255,255,0.95)"],[.25,"rgba(255,255,255,0.45)"],[1,"rgba(255,255,255,0)"]]),V=Array.from({length:4},()=>{const P=new Ge(new $e({map:C,transparent:!0,depthWrite:!1,depthTest:!1}));return P.scale.setScalar(.17),P.renderOrder=3,P});V.forEach(P=>n.add(P));const Q=ne([[0,"rgba(255,255,255,1)"],[.24,"rgba(255,255,255,1)"],[.32,"rgba(255,255,255,0.12)"],[.56,"rgba(255,255,255,0.1)"],[.66,"rgba(255,255,255,0.75)"],[.76,"rgba(255,255,255,0.08)"],[1,"rgba(255,255,255,0)"]]),J=Array.from({length:10},()=>{const P=new Ge(new $e({map:Q,transparent:!0,depthWrite:!1,depthTest:!1}));return P.scale.setScalar(.07),P.renderOrder=4,P});J.forEach(P=>n.add(P));const m=new Ge(new $e({map:ne([[0,"rgba(255,255,255,0.7)"],[.45,"rgba(255,255,255,0.22)"],[1,"rgba(255,255,255,0)"]]),transparent:!0,depthWrite:!1,fog:!1}));return m.renderOrder=-3,n.add(m),{group:n,glows:V,nodes:J,backlight:m,drift:j,place(P,z,g){t.position.x=P,t.position.z=z,L.position.x=P,L.position.z=z,i.scale.set(Math.max(1,g*1.35),.9,1)},setTheme({line:P,accent:z,cyan:g,light:p}){e.material.color.copy(P),e.material.opacity=p?1:.9,s.material.color.copy(g),s.material.opacity=p?.75:.5,i.material.opacity=p?.3:.85,a.material.color.copy(g),a.material.opacity=p?.12:.16,L.material.color.copy(p?z:g),L.material.opacity=p?.35:.6,m.material.color.copy(g),m.visible=!p,m.material.opacity=.13;const b=p?un:fn;[a,L,m,...V,...J].forEach(k=>{k.material.blending=b,k.material.needsUpdate=!0})}}}const Ms=`
  attribute vec3 previous;
  attribute vec3 next;
  attribute float side;
  attribute float along; // 0 at the newest point, 1 at the oldest
  uniform vec2 resolution;
  uniform float width; // screen pixels
  varying float vSide;
  varying float vAlong;
  varying float vHalf;

  void main() {
    mat4 toClip = projectionMatrix * modelViewMatrix;
    vec4 here = toClip * vec4(position, 1.0);
    vec4 before = toClip * vec4(previous, 1.0);
    vec4 after = toClip * vec4(next, 1.0);
    vec2 a = (here.xy / here.w - before.xy / before.w) * resolution;
    vec2 b = (after.xy / after.w - here.xy / here.w) * resolution;
    vec2 heading = (length(a) > 0.001 ? normalize(a) : vec2(0.0)) + (length(b) > 0.001 ? normalize(b) : vec2(0.0));
    heading = length(heading) > 0.001 ? normalize(heading) : vec2(1.0, 0.0);
    float half_ = width * 0.5 * (1.0 - 0.55 * along) + 1.0; // one spare pixel for a soft edge
    here.xy += vec2(-heading.y, heading.x) * side * half_ * 2.0 / resolution * here.w;
    gl_Position = here;
    vSide = side;
    vAlong = along;
    vHalf = half_;
  }
`,As=`
  uniform vec3 color;
  uniform float opacity;
  uniform float soft; // 0 = a crisp line, 1 = a glow
  varying float vSide;
  varying float vAlong;
  varying float vHalf;

  void main() {
    float fade = pow(1.0 - vAlong, 1.6);
    float crisp = clamp((1.0 - abs(vSide)) * vHalf, 0.0, 1.0);
    float glow = pow(1.0 - abs(vSide), 2.0);
    float alpha = opacity * fade * mix(crisp, glow, soft);
    if (alpha < 0.003) discard;
    gl_FragColor = vec4(color, alpha);
    #include <colorspace_fragment>
  }
`;function eo(n,{width:t,soft:e=0}){const s=new Float32Array(n*3),i=new Ve,a=m=>new mn(new Float32Array(n*2*m),m),h=a(3),d=a(3),w=a(3),L=a(1),j=a(1),C=[];for(let m=0;m<n;m+=1)L.array.set([1,-1],m*2),j.array.set([m/(n-1),m/(n-1)],m*2),m<n-1&&C.push(m*2,m*2+1,m*2+2,m*2+1,m*2+3,m*2+2);i.setIndex(C),i.setAttribute("position",h),i.setAttribute("previous",d),i.setAttribute("next",w),i.setAttribute("side",L),i.setAttribute("along",j);const V=new dn({vertexShader:Ms,fragmentShader:As,uniforms:{color:{value:new Mt},opacity:{value:1},soft:{value:e},width:{value:t},resolution:{value:new wt(1,1)}},transparent:!0,depthWrite:!1,side:Ho}),Q=new lt(i,V);Q.frustumCulled=!1;const J=(m,P,z)=>{const g=Math.min(n-1,Math.max(0,z))*3;for(let p=0;p<2;p+=1)m[(P*2+p)*3]=s[g],m[(P*2+p)*3+1]=s[g+1],m[(P*2+p)*3+2]=s[g+2]};return{mesh:Q,material:V,points:s,flush(){for(let m=0;m<n;m+=1)J(h.array,m,m),J(d.array,m,m-1),J(w.array,m,m+1);h.needsUpdate=!0,d.needsUpdate=!0,w.needsUpdate=!0},set(m){V.uniforms.opacity.value=m,Q.visible=m>.01}}}const ze=5,an=.34,rn=.23,De=56,Le=28,Ce=[["pelvis","waist"],["waist","neck"],["neck","head"],...["n","f"].flatMap(n=>[["neck",`${n}Shoulder`],[`${n}Shoulder`,`${n}Elbow`],[`${n}Elbow`,`${n}Wrist`],[`${n}Wrist`,`${n}Hand`],["pelvis",`${n}Hip`],[`${n}Hip`,`${n}Knee`],[`${n}Knee`,`${n}Ankle`],[`${n}Ankle`,`${n}Toe`]])].map(([n,t])=>[y[n],y[t]]);y.pelvis,y.head,y.nHand,y.fHand,y.nKnee,y.fKnee,y.nElbow,y.fElbow;const Ps=["nKnee","fKnee","nHip","nShoulder","nElbow","neck","waist"],Ts=Ce.map(([n,t])=>{const e=[y.pelvis,y.waist,y.neck];return e.includes(n)&&e.includes(t)?.14:[y.nHip,y.fHip,y.nKnee,y.fKnee].includes(n)?.075:.05}),zs=["Shoulder","Elbow","Hip","Knee","Ankle"].flatMap(n=>[`n${n}`,`f${n}`]),Ds={squat:["nKnee","fKnee","nHip","fHip"],lunge:["nKnee","fKnee","nHip","fHip"],deadlift:["nHip","fHip","nKnee","fKnee"],pushup:["nElbow","fElbow","nShoulder","fShoulder"],bicep_curl:["nElbow","fElbow"],shoulder_press:["nShoulder","fShoulder","nElbow","fElbow"]},Lt=Xt.degToRad,Ls=n=>n*n*(3-2*n),no={exercise:"squat",yaw:34,pitch:9,spread:1,trail:"back",echo:1,guides:!1,body:1,shiftX:0,shiftY:0,fill:1,orbit:0,hold:null};function oo(n,t){const e=new co;e.setPositions(new Float32Array(n*6));const s=new ho({transparent:!0,depthWrite:!1,...t}),i=new hs(e,s);i.frustumCulled=!1;const a=e.attributes.instanceStart.data;return{line:i,material:s,data:a.array,flush:()=>{a.needsUpdate=!0}}}function Rs(n,{reducedMotion:t=!1,onFrame:e,label:s="",freeCamera:i=!1}={}){const a=document.createElement("canvas");a.className="stage-canvas",a.tabIndex=0,a.setAttribute("role","img"),a.setAttribute("aria-label",s);let h;try{h=new No({canvas:a,antialias:!0,alpha:!0})}catch(o){throw new Error("NO_WEBGL",{cause:o})}n.prepend(a),h.setPixelRatio(Math.min(2,Math.max(1,window.devicePixelRatio||1)));const d=new Bo;d.fog=new Wo(724240,6,12);const w=new Fo(Le,1,.1,40),L=new Ko(16777215,2106668,1.5),j=new xe(16777215,1.9);j.position.set(2.2,3.5,2.6);const C=new xe(2282478,1.8),V=new xe(16777215,.9),Q=new xe(16777215,.35);d.add(L,j,C,V,Q);const J=Es();d.add(J.group);const m=Jn(),P=ws(),z=Jn();z.root.scale.y=-1,z.root.position.y=-.008,Object.values(z.materials).forEach(o=>{o.transparent=!0,o.depthWrite=!1}),z.root.traverse(o=>{o.renderOrder=-1}),d.add(m.root,P.muscles,P.group,z.root);const g=Array.from({length:ze},(o,_)=>{const A=oo(Ce.length,{linewidth:2.2});return A.pose=new Float32Array(Kt),A.fade=(1-_/(ze+.6))**1.25,d.add(A.line),A}),p=[{joint:y.pelvis,tint:"accent",width:3.2,opacity:.95},{joint:y.head,tint:"cyan",width:2.2,opacity:.85},{joint:y.nHand,tint:"trail",width:1.8,opacity:.55}].map(o=>{const _=eo(De+1,{width:o.width}),A=eo(De+1,{width:o.width*5,soft:1});return d.add(A.mesh,_.mesh),{...o,core:_,halo:A}}),b=oo(2,{linewidth:2.4,dashed:!0,dashSize:.05,gapSize:.035});d.add(b.line);const k=new Float32Array(Kt),r={bone:new Mt,far:new Mt,accent:new Mt,cyan:new Mt,bad:new Mt,back:new Mt,line:new Mt,trail:new Mt,shell:new Mt};let R=!1;function nt(){const o=getComputedStyle(document.documentElement),_=v=>o.getPropertyValue(v).trim();R=document.documentElement.getAttribute("data-theme")==="light",r.back.set(_("--chassis-bg")),r.line.set(_("--line")),r.accent.set(_("--brand-primary")),r.cyan.set(_("--cyan")),r.bad.set(_("--muscle")),r.bone.set(R?"#55616f":"#e9edf2"),r.far.set(R?"#8b96a4":"#7d8795"),r.trail.set(R?"#2b3441":"#dfe6ee"),r.shell.set(R?"#476285":_("--cyan")),d.fog.color.copy(r.back);const A=m.materials;A.trunk.color.copy(r.bone),[A.joint,A.knee].forEach(v=>{v.color.copy(r.accent),v.emissive.copy(r.accent),v.emissiveIntensity=R?.15:.45}),A.hollow.color.set(R?"#10141a":"#0b0d10"),A.weight.color.set(R?"#8a94a3":"#9aa4b2"),A.plate.color.set(R?"#2c3440":"#4a5566"),P.setTheme({muscle:r.bad,light:R}),C.color.copy(r.cyan),C.intensity=R?.8:1.8,V.intensity=R?.35:.9,J.setTheme({line:r.line,accent:r.accent,cyan:r.cyan,light:R}),g.forEach(v=>v.material.color.copy(r.trail)),p.forEach(v=>{v.core.material.uniforms.color.value.copy(r[v.tint]),v.halo.material.uniforms.color.value.copy(r[v.tint]),v.halo.material.blending=R?un:fn,v.halo.material.needsUpdate=!0}),O=!0}let O=!0,U={...no},Wt=!1,E=!t,F=1,S="squat",B=t?Xe("squat",2)+.3:.2,ut=0,tt=1,it=null;const Zt=()=>tt*tt*tt*(tt*(tt*6-15)+10);let G=0,Pt=0,It=null,ot=0;const Ot={x:0,y:0},Ht={x:0,y:0};let ft=E?1:0,St=0,kt=0,u=0,M=null;const x=new c(-1,0,0);let l=null,W=0,q=!1,mt=0,At=null;const f={yaw:34,pitch:9,spread:1,echo:1,guides:0,body:1,shiftX:0,shiftY:0,fill:1,distance:0,center:new c},le=new Float32Array(Kt),bt=new Float32Array(Kt),Ie=new Float32Array(Kt);let Ut=1,Tt=1,ce=!0,wn=!0;const bn=new c,ye=new c,he=new c,de=new c,pe=new c,ue=new c,we=new c;function fo(o,_,A){["n","f"].forEach(v=>{bn.fromArray(o,y[`${v}Hip`]*3),he.fromArray(o,y[`${v}Knee`]*3),ye.fromArray(o,y[`${v}Ankle`]*3),de.subVectors(bn,ye).normalize(),pe.copy(ye).addScaledVector(de,ue.subVectors(he,ye).dot(de)),ue.subVectors(he,pe);const I=Lt(25)*_*A;we.copy(ue).applyAxisAngle(de,I),Math.abs(pe.z+we.z)>Math.abs(pe.z+ue.z)&&we.copy(ue).applyAxisAngle(de,-I),he.copy(pe).add(we),he.toArray(o,y[`${v}Knee`]*3)})}function be(o,_,A=0){const v=Bn(S,o),I=U.hold??Xt.clamp(v.depth+A,0,1);return Ze(S,I,_),G>.001&&fo(_,I,G),{...v,depth:I}}const gn=o=>St*Math.max(0,1-o/.6),He=new c,Ne=new c,gt=new c,zt=new c;function mo(o){return S==="pushup"?o.set(0,.26,-.5):U.trail==="side"?o.set(0,0,1):o.set(-1,0,0)}const Dt={box:new je,pose:new Float32Array(Kt),key:""};function _n(){const o=`${S}:${U.hold}`;if(o!==Dt.key){Dt.key=o,Ze(S,U.hold,Dt.pose),Dt.box.makeEmpty();for(let _=0;_<Ee;_+=1)Dt.box.expandByPoint(gt.fromArray(Dt.pose,_*3));gt.fromArray(Dt.pose,y.head*3),gt.y+=.13,Dt.box.expandByPoint(gt),Dt.box.min.y=Math.min(0,Dt.box.min.y)}return Dt}function vn(){return U.hold===null?ee(S).box:_n().box}const Sn=new c,xn=new c,En=new c,fe=new c;function Be(o,_,A,v=null,I=.1){const Z=Math.tan(Lt(Le)/2);Sn.set(Math.sin(o)*Math.cos(_),Math.sin(_),Math.cos(o)*Math.cos(_)),xn.set(-Math.sin(o)*Math.sin(_),Math.cos(_),-Math.cos(o)*Math.sin(_)),En.set(Math.cos(o),0,-Math.sin(o));const{samples:X}=ee(S);let T=0;for(let K=0;K<X.length;K+=4){const et=v??(U.hold===null?X[K]:_n().pose);for(let N=0;N<Ee*(v?1:2);N+=1){fe.fromArray(et,N%Ee*3).sub(A),N>=Ee&&fe.addScaledVector(He,.92);const H=Math.max((Math.abs(fe.dot(En))+I)/(Z*w.aspect),(Math.abs(fe.dot(xn))+I)/Z)+fe.dot(Sn);H>T&&(T=H)}if(v||U.hold!==null)break}return T}function yo(o){const _=Lt(f.yaw+(i?0:Pt+Ot.x)),A=Lt(f.pitch+(i?0:Ot.y));Ne.set(Math.cos(_),0,-Math.sin(_)),He.copy(x).multiplyScalar(ze*rn*f.spread);let v=1/0,I=-1/0,Z=1/0,X=-1/0,T=0;zt.set(0,0,0),o.getCenter(zt);const K=zt.x,et=zt.z;for(let ct=0;ct<16;ct+=1){gt.set(ct&1?o.max.x:o.min.x,ct&2?o.max.y:o.min.y,ct&4?o.max.z:o.min.z),ct&8&&gt.addScaledVector(He,.92),gt.x-=K,gt.z-=et;const te=gt.dot(Ne);v=Math.min(v,te),I=Math.max(I,te),Z=Math.min(Z,gt.y),X=Math.max(X,gt.y),T=Math.max(T,Math.abs(gt.x*Math.sin(_)+gt.z*Math.cos(_)))}if(i&&U.hold!==null){const ct=Math.hypot(o.max.x-o.min.x,o.max.z-o.min.z)/2;v=-ct,I=ct,T=ct*.6}zt.set(K,(Z+X)/2,et).addScaledVector(Ne,(v+I)/2);const N=Math.tan(Lt(Le)/2),H=1-2*Math.abs(f.shiftY),yt=1-2*Math.abs(f.shiftX),Et=Math.max((X-Z)/2*1.14/(N*Math.max(.4,H)),(I-v)/2*1.1/(N*w.aspect*Math.max(.35,yt)))/f.fill+T*.55;let Nt=0;if(i)if(U.hold===null)Nt=Be(_,A,zt);else for(let ct=0;ct<8;ct+=1)Nt=Math.max(Nt,Be(ct*Math.PI/4,A,zt));return{distance:Math.max(2.3,Et,Nt),yaw:_,pitch:A}}let $=null;const Mn=o=>{!o.ctrlKey&&!o.metaKey&&o.stopPropagation()};i&&($=new Xo(w,a),$.enableDamping=!t,$.dampingFactor=.05,$.enablePan=!1,$.rotateSpeed=.75,$.zoomSpeed=.8,$.minPolarAngle=Lt(38),a.style.touchAction="pan-y",$.addEventListener("start",()=>{At=!0,q=!0,l=null,W=0}),$.addEventListener("end",()=>{At=null}),$.addEventListener("change",()=>{O=!0}),n.addEventListener("wheel",Mn,{capture:!0,passive:!0}));const We=new c,xt=new ln,ge=()=>({theta:Lt(U.yaw),phi:Lt(90-U.pitch)});function wo(o){if(mt||(mt=f.distance,$.target.copy(f.center),w.position.setFromSphericalCoords(f.distance,ge().phi,ge().theta).add(f.center),l=null),We.subVectors(w.position,$.target).multiplyScalar(f.distance/mt),mt=f.distance,$.target.copy(f.center),xt.setFromVector3(We),l){const A=t?1:1-Math.exp(-o*4.5),v=l.theta-xt.theta,I=Math.atan2(Math.sin(v),Math.cos(v)),Z=l.phi-xt.phi,X=f.distance-xt.radius;xt.theta+=I*A,xt.phi+=Z*A,xt.radius+=X*A,Math.abs(I)<.004&&Math.abs(Z)<.004&&Math.abs(X)<.01&&(l=null)}if(W){const A=t||Math.abs(W)<.05?W:W*(1-Math.exp(-o*10));W-=A,xt.theta+=Lt(A)}w.position.setFromSpherical(xt).add($.target),$.minDistance=f.distance*.55,$.maxDistance=f.distance*1.7;const _=Math.acos(Xt.clamp((.12-f.center.y)/xt.radius,-1,1));$.maxPolarAngle=Math.min(Lt(94),_),$.update(o)&&(O=!0)}function bo(o){$&&(w.position.sub($.target).multiplyScalar(o).add($.target),q=!0,l=null,O=!0)}const Bt=new c,_e=new c;function go(){Bt.subVectors(w.position,f.center).setY(0).normalize(),_e.set(Bt.z,0,-Bt.x),C.position.copy(Bt).multiplyScalar(-2.2).addScaledVector(_e,1.6).setY(1.4),V.position.copy(Bt).multiplyScalar(-2.2).addScaledVector(_e,-1.6).setY(2.1),Q.position.copy(Bt).multiplyScalar(2).addScaledVector(_e,-1.5).setY(.5)}function _o(o,_,A){Ce.forEach(([v,I],Z)=>{for(let X=0;X<3;X+=1)o.data[Z*6+X]=_[v*3+X]+A.getComponent(X),o.data[Z*6+3+X]=_[I*3+X]+A.getComponent(X)}),o.flush()}const qt=new c,Ft=new c,Fe={figure:[]},Qt=[],vo=[0,.5,1].map(()=>({pose:new Float32Array(Kt),screen:{figure:[]}})),Ke=new Mt,An=new Mt;function Pn(o,_,A){Ps.forEach(T=>{Ft.fromArray(o,y[T]*3).project(w);const K=A[T]??(A[T]={x:0,y:0});K.x=(Ft.x+1)/2*Ut,K.y=(1-Ft.y)/2*Tt});let v=0;const I=(T,K,et,N)=>{(Qt[v]??(Qt[v]=new re)).set(T,K,et,N),v+=1};Ce.forEach(([T,K],et)=>{for(let N=0;N<1;N+=.25)I(o[T*3]+(o[K*3]-o[T*3])*N,o[T*3+1]+(o[K*3+1]-o[T*3+1])*N,o[T*3+2]+(o[K*3+2]-o[T*3+2])*N,Ts[et])});const Z=y.head*3;if(I(o[Z],o[Z+1]+.01,o[Z+2],.12),_){const T=_==="barbell"?[-.57,-.3,0,.3,.57]:[-.1,.1];for(let K=0;K<(_==="barbell"?1:2);K+=1){const et=Ue+K*6;T.forEach(N=>I(o[et]+o[et+3]*N,o[et+1]+o[et+4]*N,o[et+2]+o[et+5]*N,.07))}}A.figure.length=v;const X=Tt/(2*w.position.distanceTo(f.center)*Math.tan(Lt(Le)/2));for(let T=0;T<v;T+=1){Ft.set(Qt[T].x,Qt[T].y,Qt[T].z).project(w);const K=A.figure[T]??(A.figure[T]={x:0,y:0,r:0});K.x=(Ft.x+1)/2*Ut,K.y=(1-Ft.y)/2*Tt,K.r=Qt[T].w*X}return A}function So(o,_){const A=ee(S).loadType;m.update(bt,A),z.update(bt,A);const v=Ls(tt),I=U.hold!==null;g.forEach((D,st)=>{const at=an*(st+1);be(B-at,D.pose,gn(at)),qt.copy(x).multiplyScalar((st+1)*rn*f.spread),_o(D,D.pose,qt),D.material.opacity=I?0:.26*D.fade*v*Math.min(1,f.spread*2.5)*f.echo,D.line.visible=D.material.opacity>.01});const Z=an*ze;for(let D=0;D<=De;D+=1){const st=D/De*Z;be(B-st,k,gn(st)),qt.copy(x).multiplyScalar(st/an*rn*f.spread),p.forEach(({joint:at,core:_t})=>{_t.points[D*3]=k[at*3]+qt.x,_t.points[D*3+1]=k[at*3+1]+qt.y,_t.points[D*3+2]=k[at*3+2]+qt.z})}p.forEach(D=>{D.halo.points.set(D.core.points),D.core.flush(),D.halo.flush();const st=I?0:v*Math.min(1,f.spread*1.3);D.core.set(D.opacity*st),D.halo.set((R?.12:.34)*D.opacity*st)}),b.line.visible=f.guides>.02,b.line.visible&&(["n","f"].forEach((D,st)=>{const at=bt[y[`${D}Toe`]*3],_t=bt[y[`${D}Toe`]*3+2];b.data.set([at,.005,_t,at,.78,_t],st*6)}),b.flush(),b.line.computeLineDistances(),b.material.color.copy(r.accent).lerp(r.bad,G),b.material.opacity=f.guides);const X=G,T=G,K=Math.atan2(w.position.x-f.center.x,w.position.z-f.center.z),et=Math.abs(Math.cos(K)),N=m.materials;Ke.copy(r.bone).lerp(r.far,et),N.fArm.color.copy(Ke),N.fLeg.color.copy(Ke).lerp(r.bad,T),N.nArm.color.copy(r.bone),N.nLeg.color.copy(r.bone).lerp(r.bad,T),N.knee.color.copy(r.accent).lerp(r.bad,T),N.knee.emissive.copy(N.knee.color),Object.entries(z.materials).forEach(([D,st])=>{st.color.copy(N[D].color),st.opacity=R?.05:.09});const H=I?.8:o.effort,yt=t?0:Math.sin(ut*Math.PI*2*1.15);An.copy(r.shell).lerp(r.bad,X*.85),P.setShell(An,f.body*(R?.75:1)),P.setMuscles(Go[S]||[],H,f.body,yt),P.update(bt,ut);const Et=vn(),Nt=Et.getCenter(Ft);J.place(Nt.x,Nt.z,Et.max.x-Et.min.x),Bt.subVectors(w.position,f.center).setY(0).normalize(),J.backlight.position.copy(f.center).addScaledVector(Bt,-1.1),J.backlight.scale.setScalar(Math.max(1.6,Et.max.y-Et.min.y)*1.5);const ct=Ds[S];zs.forEach((D,st)=>{const at=J.nodes[st],_t=ct.includes(D),xo=T>.4&&D.endsWith("Knee");at.position.fromArray(bt,y[D]*3),at.material.color.copy(xo?r.bad:_t?r.accent:r.cyan),at.material.opacity=(_t?.95:.5)*(D[0]==="f"?1-.45*et:1)*f.body*(R?.55:1),at.scale.setScalar(_t?.082*(1+.12*H*yt):.056)}),J.glows.forEach((D,st)=>{const at=ct[st];if(D.visible=!!at,!at)return;const _t=T>.4&&at.endsWith("Knee");D.position.fromArray(bt,y[at]*3),D.material.color.copy(_t?r.bad:r.accent),D.material.opacity=(R?.22:.5)*(.35+.65*H)*f.body*(_t?1.8:1),D.scale.setScalar(_t?.3:.17*(1+.2*H*yt))}),h.render(d,w),Pn(bt,A,Fe),Fe.rep=vo.slice(0,I?1:3).map((D,st)=>(Ze(S,I?U.hold:st/2,D.pose),Pn(D.pose,A,D.screen)));const te=Yo(S);(e==null?void 0:e({screen:Fe,pose:bt,time:(B%te+te)%te,exercise:S,label:o.label,depth:o.depth,index:o.index,rep:o.rep,playing:E,dt:_}))&&(O=!0)}let Tn=performance.now(),Ye=0;function zn(o){Ye=requestAnimationFrame(zn),Dn(Math.min(.05,Math.max(0,(o-Tn)/1e3))),Tn=o}function Dn(o){var N;if(document.hidden||!wn)return;U.exercise!==S&&(Ie.set(bt),M=ee(S).loadType,St=0,kt=0,S=U.exercise,B=It??(t?Xe(S,2)+.3:.6),tt=t||ce?1:0,it=tt<1?{distance:f.distance,center:f.center.clone()}:null,O=!0);const _=performance.now()<ot?2:5,A=t||ce?1:1-Math.exp(-o*_),v=(H,yt)=>Math.abs(yt-H)<.001?yt:(O=!0,H+(yt-H)*A);["yaw","pitch","spread","echo","body","shiftX","shiftY","fill"].forEach(H=>{f[H]=v(f[H],U[H])}),f.guides=v(f.guides,U.guides?1:0),G=v(G,U.guides&&Wt?1:0),Ot.x=v(Ot.x,Ht.x),Ot.y=v(Ot.y,Ht.y);const I=mo(gt);["x","y","z"].forEach(H=>{x[H]=v(x[H],I[H])}),tt<1&&(tt=Math.min(1,tt+o/.7),O=!0);const Z=E&&U.hold===null?F:0;if(ft=t?Z:ft+(Z-ft)*(1-Math.exp(-o*12)),Math.abs(Z-ft)<.01&&(ft=Z),St||kt){const yt=Math.exp(-11*o),Et=(kt+11*St)*o;kt=(kt-11*Et)*yt,St=(St+Et)*yt,Math.abs(St)<.002&&Math.abs(kt)<.02&&(St=0,kt=0),O=!0}if(It!==null){const H=It-B;Math.abs(H)>.002&&(B+=t?H:H*(1-Math.exp(-o*9)),O=!0)}else ft>0&&U.hold===null&&(B+=o*ft,O=!0);t||(E&&(ut+=o,J.drift(ut),O=!0),U.orbit&&!At&&(i?!q&&!l&&(W+=U.orbit*o):(Pt+=U.orbit*o,O=!0)));const X=vn(),T=yo(X);if(it){const H=Zt();f.center.lerpVectors(it.center,zt,H);let{yaw:yt,pitch:Et}=T;i&&mt&&(xt.setFromVector3(We.subVectors(w.position,$.target)),yt=xt.theta,Et=Math.PI/2-xt.phi),be(B,le,St),Wn(Ie,le,H,bt,M,ee(S).loadType);const Nt=it.distance+(T.distance-it.distance)*H;f.distance=Math.max(Nt,Be(yt,Et,f.center,bt,.1+.14*Math.sin(Math.PI*H))),tt===1&&(it=null),O=!0}else f.distance=v(f.distance||T.distance,T.distance),f.center.x=v(f.center.x,zt.x),f.center.y=v(f.center.y,zt.y),f.center.z=v(f.center.z,zt.z);if(i&&wo(o),!O)return;O=!1,ce=!1,i||(w.position.set(f.center.x+Math.sin(T.yaw)*Math.cos(T.pitch)*f.distance,f.center.y+Math.sin(T.pitch)*f.distance,f.center.z+Math.cos(T.yaw)*Math.cos(T.pitch)*f.distance),w.lookAt(f.center)),Math.abs(f.shiftX)>.001||Math.abs(f.shiftY)>.001?w.setViewOffset(Ut,Tt,-f.shiftX*Ut,-f.shiftY*Tt,Ut,Tt):(N=w.view)!=null&&N.enabled&&w.clearViewOffset();const K=w.position.distanceTo(f.center);d.fog.near=K+.3,d.fog.far=K+4.5,go();const et=be(B,le,St);u=et.depth,tt<1?Wn(Ie,le,Zt(),bt,M,ee(S).loadType):bt.set(le),So(et,o)}function ve(){Ut=Math.max(1,n.clientWidth),Tt=Math.max(1,n.clientHeight),h.setSize(Ut,Tt,!1),w.aspect=Ut/Tt,w.updateProjectionMatrix(),[...g,b].forEach(o=>o.material.resolution.set(Ut,Tt)),p.forEach(o=>[o.core,o.halo].forEach(_=>_.material.uniforms.resolution.value.set(Ut,Tt))),O=!0}const Ln=o=>{var _;At={x:o.clientX,yaw:Pt},(_=a.setPointerCapture)==null||_.call(a,o.pointerId)},On=o=>{At&&(Pt=At.yaw-(o.clientX-At.x)*.45,O=!0)},Se=()=>{At=null},kn=o=>{t||o.pointerType!=="mouse"||(Ht.x=-(o.clientX/window.innerWidth-.5)*12,Ht.y=(o.clientY/window.innerHeight-.5)*5)},Un=o=>{i?W+=o:Pt+=o,O=!0},Cn=o=>{o.key==="ArrowLeft"||o.key==="ArrowRight"?(o.preventDefault(),q=!0,l=null,Un(o.key==="ArrowLeft"?-12:12)):i&&!o.ctrlKey&&!o.metaKey&&["+","=","-"].includes(o.key)&&(o.preventDefault(),bo(o.key==="-"?1.12:1/1.12))};i||(a.addEventListener("pointerdown",Ln),a.addEventListener("pointermove",On),a.addEventListener("pointerup",Se),a.addEventListener("pointercancel",Se),window.addEventListener("pointermove",kn,{passive:!0})),a.addEventListener("keydown",Cn);const Rn=new ResizeObserver(ve);Rn.observe(n);const Jt=typeof IntersectionObserver>"u"?null:new IntersectionObserver(([o])=>{wn=o.isIntersecting,O=!0});Jt==null||Jt.observe(n);const jn=o=>o.preventDefault();a.addEventListener("webglcontextlost",jn),a.addEventListener("webglcontextrestored",ve);const Vn=new MutationObserver(nt);return Vn.observe(document.documentElement,{attributes:!0,attributeFilter:["data-theme"]}),nt(),ve(),Ye=requestAnimationFrame(zn),{canvas:a,setView(o,{newChapter:_=!1}={}){U={...no,...o},_&&(Pt=0,W=0,q=!1,mt&&(l=ge())),O=!0,ce&&Dn(0)},setMistake(o){Wt=o,o&&!E&&(B=Xe(S,2)+.3),O=!0},setPlaying(o){E=o,O=!0},setSpeed(o){F=o},seek(o){!t&&U.hold===null&&(St=u-Bn(S,o).depth,kt=0),B=o,It=null,E=!1,ft=0,O=!0},scrub(o){It=o,O=!0},flyIn({yaw:o=-70,pitch:_=34,fill:A=.45}={}){t||(Object.assign(f,{yaw:U.yaw+o,pitch:_,fill:A,spread:U.spread,shiftX:U.shiftX,shiftY:U.shiftY,body:U.body,distance:0}),ce=!1,ot=performance.now()+2200,O=!0)},turn:Un,recenter(){i&&(l=ge(),W=0,q=!1,O=!0)},dispose(){cancelAnimationFrame(Ye),Rn.disconnect(),Jt==null||Jt.disconnect(),Vn.disconnect(),a.removeEventListener("pointerdown",Ln),a.removeEventListener("pointermove",On),a.removeEventListener("pointerup",Se),a.removeEventListener("pointercancel",Se),a.removeEventListener("keydown",Cn),window.removeEventListener("pointermove",kn),n.removeEventListener("wheel",Mn,{capture:!0}),$==null||$.dispose(),a.removeEventListener("webglcontextlost",jn),a.removeEventListener("webglcontextrestored",ve),d.traverse(o=>{var A,v;(A=o.geometry)==null||A.dispose();const _=o.material;_&&((v=_.map)==null||v.dispose(),_.dispose())}),h.dispose(),h.forceContextLoss(),a.remove()}}}export{Rs as createStage};
