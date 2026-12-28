// Schlüssel der Messwerte, die Dienst und Oberfläche gezielt ansprechen. Ein Schlüssel ist "<seite>.<beschriftung>":
// Er entsteht aus der Beschriftung, die das ISG auf der Seite zeigt (slug() in server/isg.ts). Benennt eine neue
// ISG-Version eine Zeile um, zeigt die Oberfläche dort „–“ und der Verlauf beginnt unter neuem Schlüssel: dann hier anpassen.
// Liest der Dienst aus Föhn statt vom ISG, bildet server/foehn-map.ts dessen Werte auf dieselben Schlüssel ab.
export const KEYS = {
  flow: 'anlage.vorlauftemp',
  return: 'anlage.ruecklauftemp',
  volumeFlow: 'anlage.volumenstrom',
  outside: 'anlage.aussentemperatur',
  circuitTarget: 'anlage.sollwert_hk1',
  circuitActual: 'anlage.istwert_hk1',
  circuitPressure: 'anlage.druck_heizkreis',
  roomActual: 'anlage.raumisttemp_hk1',
  roomTarget: 'anlage.raumsolltemp_hk1',
  waterActual: 'anlage.ww_isttemp',
  waterTarget: 'anlage.ww_solltemp',
  supplyFan: 'anlage.zuluft_ist_luefterdrehzahl',
  exhaustFan: 'anlage.abluft_ist_luefterdrehzahl',
  outgoingFan: 'waermepumpe.fortluft_ist_luefterdrehzahl',
  airflowTarget: 'anlage.zuluft_soll_volumenstrom',
  hotGas: 'waermepumpe.heissgastemp',
  condenser: 'waermepumpe.verfluessigertemp',
  evaporator: 'waermepumpe.verdampfertemp',
  highPressure: 'waermepumpe.hochdruck',
  lowPressure: 'waermepumpe.niederdruck',
  heatHeatingDay: 'waermepumpe.wm_heizen_tag',
  heatHeatingTotal: 'waermepumpe.wm_heizen_summe',
  heatWaterDay: 'waermepumpe.wm_ww_tag',
  heatWaterTotal: 'waermepumpe.wm_ww_summe',
  heatRecoveryDay: 'waermepumpe.wm_wrg_tag',
  powerHeatingDay: 'waermepumpe.p_heizung_tag',
  powerHeatingTotal: 'waermepumpe.p_heizung_summe',
  powerWaterDay: 'waermepumpe.p_ww_tag',
  powerWaterTotal: 'waermepumpe.p_ww_summe',
  /** Vom Dienst berechnet, nicht vom ISG gelesen */
  heatOutput: 'berechnet.heizleistung',
  /** Statussymbol (Flag), kein Messwert */
  circuitPump: 'status.heizkreispumpe',
  /** Statussymbol (Flag), kein Messwert */
  compressor: 'status.verdichter',
} as const;
