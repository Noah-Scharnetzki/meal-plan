/* Generates the PWA icons as real PNGs — no image library, just zlib.
   Run once (or after changing the look): node tools/make-icons.js
   Writes icon-192.png, icon-512.png and apple-touch-icon.png into /icons.

   The mark is a simple white bowl on the app's terracotta background, full-bleed
   so it survives the round/squircle masks Android and iOS apply. */
var zlib = require('zlib');
var fs = require('fs');
var path = require('path');

// terracotta background (the app's --accent), white bowl
var BG = [0xb4, 0x55, 0x3a];
var FG = [0xff, 0xff, 0xff];

var CRC = (function () {
  var t = [];
  for (var n = 0; n < 256; n++) {
    var c = n;
    for (var k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return function (buf) {
    var c = 0xffffffff;
    for (var i = 0; i < buf.length; i++) c = t[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
})();

function chunk(type, data) {
  var len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  var typeBuf = Buffer.from(type, 'ascii');
  var body = Buffer.concat([typeBuf, data]);
  var crc = Buffer.alloc(4); crc.writeUInt32BE(CRC(body), 0);
  return Buffer.concat([len, body, crc]);
}

function encodePNG(size, pixels) {
  var sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  var ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;

  // raw scanlines: a leading filter byte (0) per row, then RGBA
  var raw = Buffer.alloc(size * (1 + size * 4));
  var o = 0;
  for (var y = 0; y < size; y++) {
    raw[o++] = 0;
    for (var x = 0; x < size; x++) {
      var i = (y * size + x) * 4;
      raw[o++] = pixels[i]; raw[o++] = pixels[i + 1]; raw[o++] = pixels[i + 2]; raw[o++] = pixels[i + 3];
    }
  }
  var idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

// 4x supersampling so the curves are not jagged
function draw(size) {
  var S = 4, N = size * S;
  var acc = new Float32Array(size * size * 4);
  var cx = N / 2, cy = N * 0.54, R = N * 0.28;
  var rimRx = R * 1.10, rimRy = R * 0.24;

  for (var y = 0; y < N; y++) {
    for (var x = 0; x < N; x++) {
      var col = BG, dx = x - cx, dy = y - cy;
      // bowl body: lower half of a disc
      if (dy >= 0 && dx * dx + dy * dy <= R * R) col = FG;
      // rim: an oval lip across the top of the bowl
      var ex = dx / rimRx, ey = dy / rimRy;
      if (ex * ex + ey * ey <= 1) col = FG;

      var px = (x / S) | 0, py = (y / S) | 0, oi = (py * size + px) * 4;
      acc[oi] += col[0]; acc[oi + 1] += col[1]; acc[oi + 2] += col[2]; acc[oi + 3] += 255;
    }
  }
  var out = Buffer.alloc(size * size * 4), per = S * S;
  for (var p = 0; p < size * size; p++) {
    out[p * 4] = Math.round(acc[p * 4] / per);
    out[p * 4 + 1] = Math.round(acc[p * 4 + 1] / per);
    out[p * 4 + 2] = Math.round(acc[p * 4 + 2] / per);
    out[p * 4 + 3] = Math.round(acc[p * 4 + 3] / per);
  }
  return out;
}

var dir = path.join(__dirname, '..', 'icons');
fs.mkdirSync(dir, { recursive: true });
[[192, 'icon-192.png'], [512, 'icon-512.png'], [180, 'apple-touch-icon.png']].forEach(function (s) {
  fs.writeFileSync(path.join(dir, s[1]), encodePNG(s[0], draw(s[0])));
  console.log('wrote icons/' + s[1]);
});
