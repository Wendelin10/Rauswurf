// Nachrichten laufen über einen öffentlichen MQTT-Vermittler (beide Seiten verbinden sich nur nach außen).
// Inhalt und Kanalname werden aus dem Raumcode abgeleitet, damit Fremde nicht einfach mitlesen.
window.Net = {
  async open(room, myId, onMessage, onStatus) {
    const enc = new TextEncoder();
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode('rauswurf:' + room)));
    const key = await crypto.subtle.importKey('raw', hash, 'AES-GCM', false, ['encrypt', 'decrypt']);
    const channel = 'rauswurf/' + Array.from(hash.slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');

    const client = mqtt.connect('wss://broker.emqx.io:8084/mqtt', { reconnectPeriod: 2000, connectTimeout: 10000 });
    client.on('connect', () => { client.subscribe(`${channel}/${myId}`); onStatus(true); });
    client.on('close', () => onStatus(false));

    let inbox = Promise.resolve();
    client.on('message', (topic, data) => {
      inbox = inbox.then(async () => {
        const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.subarray(0, 12) }, key, data.subarray(12));
        onMessage(JSON.parse(new TextDecoder().decode(plain)));
      }).catch((e) => console.warn('Nachricht verworfen', e));
    });

    let outbox = Promise.resolve();
    return {
      send(to, message) {
        const text = enc.encode(JSON.stringify(message)); // sofort festhalten, der Stand ändert sich weiter
        outbox = outbox.then(async () => {
          const iv = crypto.getRandomValues(new Uint8Array(12));
          const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, text));
          const packet = new Uint8Array(12 + sealed.length);
          packet.set(iv);
          packet.set(sealed, 12);
          client.publish(`${channel}/${to}`, packet);
        });
      },
    };
  },
};
