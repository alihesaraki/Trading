/* ---------- Start ---------- */
/* Single start signal. Features that need init work (ticker-data loads the coin list, chart and socket; candle-colors applies the saved
   colours) subscribed to APP_START earlier in the manifest, so this file must stay after all of them. mobile-nav and multichart load
   after it on purpose and initialise themselves.
*/
appEvents.emit(APP_EVENTS.APP_START);
