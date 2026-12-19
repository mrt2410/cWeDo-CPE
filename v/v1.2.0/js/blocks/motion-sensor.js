/* ================= Motion/Distance Sensor (hub IO type 35) ================= */
const DIST_EPS=0.2;     /* how much movement counts as a distance change */

const Motion={
  get state(){ return activeIO().motion; },
  set state(v){ activeIO().motion=v; },
  reset(io){ const target=io||activeIO(); target.motion={port:null,value:null,prev:null,raw:null}; },
  onAttach(port,h){ activeIO(h).motion.port=port; configurePort(port,DEV_DISTANCE,h); },
  onDetach(port,h){ const io=activeIO(h); if(io.motion.port===port) Motion.reset(io); },
  onValue(val,raw,io){
    const target=io||activeIO();
    const prev=target.motion.value, cur=Math.max(0,Math.min(10,val));
    target.motion.prev=prev; target.motion.value=cur; target.motion.raw=raw;
    if(prev!=null){
      const d=cur-prev;
      if(Math.abs(d)>DIST_EPS) bump('AnyDistanceChange',target);
      if(d<-DIST_EPS) bump('DistanceChangeCloser',target);
      if(d> DIST_EPS) bump('DistanceChangeFurther',target);
    }
  },
  attached(io){ return (io||activeIO()).motion.port!=null; },
  describe(io){
    const d=(io||activeIO()).motion;
    return '<div class="prow"><b>Distance</b> '+(d.port?'port '+d.port+
        (d.value!=null?' — '+d.value.toFixed(1):''):'not attached')+
        (d.raw?'<span class="raw">'+d.raw+'</span>':'')+'</div>';
  }
};
