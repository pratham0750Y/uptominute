export function wireRadio(player, status, buttons) {
  let current = 0;
  for (const button of buttons) {
    button.onclick = () => {
      const streams = JSON.parse(button.dataset.streams);
      const station = button.dataset.station;
      function tryStream(index) {
        const attempt = ++current;
        const retry = () => {
          if (attempt === current && player.isConnected) tryStream(index + 1);
        };
        player.onerror = player.onplaying = null;
        if (index >= streams.length) {
          player.removeAttribute("src");
          player.load();
          status.textContent = `${station}: the streams could not be played. Try the station website.`;
          return;
        }
        status.textContent = `${index ? "Trying another stream for" : "Connecting to"} ${station}…`;
        player.src = streams[index];
        player.onerror = () => { if (player.error) retry(); };
        player.onplaying = () => { status.textContent = `Playing ${station}`; };
        // Start in the click handler, without a network request that can consume the user gesture.
        player.play().catch((err) => {
          if (attempt !== current || !player.isConnected || err.name === "AbortError") return;
          if (err.name === "NotAllowedError") status.textContent = `${station}: press Play on the audio controls to listen.`;
          else retry();
        });
      }
      tryStream(0);
    };
  }
}
