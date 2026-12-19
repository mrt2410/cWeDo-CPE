/* ================= Motor (hub IO type 1) ================= */
/* ---- motor state. Power and direction are remembered but never assumed:
   until a program sets both, Motor On For does nothing. ---- */
const ensureMotorPorts=io=>{
  if(!io.motorPorts) io.motorPorts={1:{power:null,dir:null},2:{power:null,dir:null}};
  return io.motorPorts;
};
const hubMotorState=(h,port)=>{
  const io=activeIO(h);
  if(port===1||port===2) return ensureMotorPorts(io)[port];
  return io.motorState;
};
const setMotorProp=(h,port,key,val)=>{
  const io=activeIO(h), mp=ensureMotorPorts(io);
  if(port===1||port===2){ mp[port][key]=val; return; }
  io.motorState[key]=val; mp[1][key]=val; mp[2][key]=val;
};
const readMotorState=(h,port)=>{
  const io=activeIO(h), mp=ensureMotorPorts(io);
  if(port===1||port===2){
    return {
      power:mp[port].power!=null?mp[port].power:io.motorState.power,
      dir:mp[port].dir!=null?mp[port].dir:io.motorState.dir
    };
  }
  return io.motorState;
};
const motorPortLabel=port=>(port===1||port===2)?('port '+port):'both ports';
const DEFAULT_LEVEL=10;    /* until Motor Power carries an input */

/* Level 1-10 maps onto raw 1-100 power range; motorRun() applies the stall-floor
   compensation (remaps 1-100 → 35-100), so this function provides the uncompensated input. */
const levelToPower=l => l<=0 ? 0 : Math.min(l,10)*10;

/* -100..100; negative is encoded as 256+value. Both ports are addressed so any
   attached motor responds, and both packets are dispatched before either is
   awaited so the motors start and stop together.
   Non-zero power is remapped from 1-100 onto 35-100 (MOTOR_POWER_OFFSET):
   measured on real hardware, the motor stalls below ~35%, so a program
   asking for "low power" would otherwise silently do nothing. Zero is left
   alone — that's a real stop, not "as slow as possible". */
const MOTOR_POWER_OFFSET=35;
async function motorRun(power,h,port){
  const target=h===undefined?activeHub():h;
  if(!target||!target.out){ log('motor: no hub connected — command skipped'); return false; }
  const p=Math.max(-100,Math.min(100,Math.round(power)));
  const mag=Math.abs(p);
  const compensated = mag===0 ? 0
    : Math.round(MOTOR_POWER_OFFSET+((100-MOTOR_POWER_OFFSET)/100)*mag);
  const signed = p<0 ? -compensated : compensated;
  const b=signed<0?256+signed:signed;
  const ports=(port===1||port===2)?[port]:[1,2];
  const pk=ports.map(pt=>new Uint8Array([pt,0x01,0x01,b]));
  const t0=(self.performance||Date).now();
  try{
    /* dispatched one after the other, but unacknowledged: each resolves as soon
       as it is queued rather than waiting a round trip for the hub to reply */
    for(const d of pk) await writeOut(target.out,d,target);
  }catch(e){ log('motor write failed: '+e.message); return false; }
  log(hubLogPrefix(target)+'motor -> '+p+'% (compensated '+signed+'%)  ('+motorPortLabel(port)+' in '+
      Math.round((self.performance||Date).now()-t0)+'ms)');
  return true;
}

/* the LEGO SDK's MOTOR_POWER_BRAKE constant: instant stop (vs. power 0,
   which drifts/coasts to a stop under inertia — MotorOffBlock's behavior) */
const MOTOR_POWER_BRAKE=127;
async function motorBrake(h,port){
  const target=h===undefined?activeHub():h;
  if(!target||!target.out){ log('motor brake: no hub connected — command skipped'); return false; }
  const ports=(port===1||port===2)?[port]:[1,2];
  const pk=ports.map(pt=>new Uint8Array([pt,0x01,0x01,MOTOR_POWER_BRAKE]));
  try{ for(const d of pk) await writeOut(target.out,d,target); }
  catch(e){ log('motor brake write failed: '+e.message); return false; }
  log(hubLogPrefix(target)+'motor -> brake ('+motorPortLabel(port)+')');
  return true;
}

const Motor={
  async execPower(it,r){
    const h=runnerHub(r), port=motorBlockPort(it), pfx=hubLogPrefix(h);
    const lvl=inputNumber(it,DEFAULT_LEVEL,h);
    if(lvl==null) log(pfx+'Motor Power: no input attached — power left unset');
    else { const pw=levelToPower(lvl); setMotorProp(h,port,'power',pw); log(pfx+'power set to '+pw+'% ('+motorPortLabel(port)+')'); }
    await sleep(STEP,r);
  },
  async execThisWay(it,r){
    const h=runnerHub(r), port=motorBlockPort(it);
    setMotorProp(h,port,'dir',-1); log(hubLogPrefix(h)+'direction set: this way ('+motorPortLabel(port)+')'); await sleep(STEP,r);
  },
  async execThatWay(it,r){
    const h=runnerHub(r), port=motorBlockPort(it);
    setMotorProp(h,port,'dir',1); log(hubLogPrefix(h)+'direction set: that way ('+motorPortLabel(port)+')'); await sleep(STEP,r);
  },
  async execOff(it,r){
    await motorRun(0,runnerHub(r),motorBlockPort(it)); await sleep(STEP,r);
  },
  async execOnFor(it,r){
    const h=runnerHub(r), port=motorBlockPort(it), ms=readMotorState(h,port), pfx=hubLogPrefix(h);
    if(ms.power==null||ms.dir==null){
      log(pfx+'Motor On For skipped — '+
          (ms.power==null?'no power set':'')+
          (ms.power==null&&ms.dir==null?' and ':'')+
          (ms.dir==null?'no direction set':''));
      await sleep(STEP,r); return;
    }
    const secs=inputNumber(it,DEFAULT_SECONDS,h)??DEFAULT_SECONDS;
    await motorRun(ms.power*ms.dir,h,port);
    /* the stop is in a finally so the motor cannot be left spinning by an
       error, a stop press, or the program being edited mid-run */
    try{ await sleep(secs*1000,r); }
    finally{ await motorRun(0,h,port); }
  },
  async execBrake(it,r){
    await motorBrake(runnerHub(r),motorBlockPort(it)); await sleep(STEP,r);
  }
};

registerCustomBlock('MotorBrakeBlock',{label:'Brake',group:'Motor'});
