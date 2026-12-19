/* ================= Hub button + battery (standard GATT services,
   not covered by the WeDo2 IOType enum — these aren't attachable devices,
   they're the hub itself) ================= */
const C_BUTTON='00001526-1212-efde-1523-785feabcd123';

const Telemetry={
  async wireButtonBattery(h,svc,server){
    try{
      const bc=await svc.getCharacteristic(C_BUTTON);await bc.startNotifications();
      if(!h._onButton) h._onButton=ev=>{
        h.pressed=ev.target.value.getUint8(0)===1;log(hubLogPrefix(h)+'button '+(h.pressed?'DOWN':'up'));
        if(h.pressed) triggerButtonPress(h);
        renderHubs();
      };
      if(bc.removeEventListener) bc.removeEventListener('characteristicvaluechanged',h._onButton);
      bc.addEventListener('characteristicvaluechanged',h._onButton);
      try{h.pressed=(await bc.readValue()).getUint8(0)===1;}catch(e){}
      log(hubLogPrefix(h)+'button notifications on');
    }catch(e){log(hubLogPrefix(h)+'button characteristic failed: '+e.message);}
    try{
      const bs=await server.getPrimaryService('battery_service');
      const bl=await bs.getCharacteristic('battery_level');
      h.battery=(await bl.readValue()).getUint8(0);await bl.startNotifications();
      if(!h._onBattery) h._onBattery=ev=>{h.battery=ev.target.value.getUint8(0);renderHubs();};
      if(bl.removeEventListener) bl.removeEventListener('characteristicvaluechanged',h._onBattery);
      bl.addEventListener('characteristicvaluechanged',h._onBattery);
    }catch(e){log(hubLogPrefix(h)+'battery unavailable: '+e.message);}
  }
};
