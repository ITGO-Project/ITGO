import path from "node:path";
import { readFile, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import installer from "@ffmpeg-installer/ffmpeg";
const run = promisify(execFile);
export const fps = 12;
const scenes = [
  [
    0,
    5,
    "여행 코스",
    "부산 해안을 따라\n세 가게를 만나요",
    "여행자가 부산을 선택하고 맛집, 카페, 소품점으로 이어지는 코스를 확인합니다.",
  ],
  [
    5,
    12,
    "관광패스",
    "여행에 맞는\n패스를 골라요",
    "무료 패스를 받으면 코스에 포함된 가게별 쿠폰이 생깁니다. 유료 패스는 출시 준비 중입니다.",
  ],
  [
    12,
    27,
    "첫 쿠폰 사용",
    "광안리 카페에서\nQR을 보여줘요",
    "카페가 실제 QR을 읽고 6,000원 주문을 확인합니다. 최소 주문 조건을 충족해 1,000원을 할인합니다.",
  ],
  [
    27,
    37,
    "재사용 확인",
    "같은 쿠폰을\n다시 제시하면",
    "별도 주문 번호로 같은 쿠폰을 제출합니다. 컨트랙트가 이미 사용한 쿠폰으로 판정해 두 번째 할인을 차단합니다.",
  ],
  [
    37,
    48,
    "가맹점 현황",
    "가게에는 사용\n한 건만 남아요",
    "직원이 사용 완료와 사용 거절을 구별해 봅니다. 누적 할인 금액에는 첫 주문의 1,000원만 반영됩니다.",
  ],
  [
    48,
    55,
    "거래 증빙",
    "쿠폰 사용 기록",
    "",
  ],
];
export async function backgrounds(browser, scratch, root, proof) {
  const plate = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const logo = (await readFile(path.join(root, "frontend/public/assets/logo.png"))).toString("base64");
  const [accepted, rejected] = proof.history;
  const amount = (n) => new Intl.NumberFormat("ko-KR").format(n) + "원";
  const closingRows = [
    ["첫 주문", amount(accepted.discount) + " 할인", "블록 #" + accepted.block_no],
    ["다음 주문", "재사용 거절", "할인 " + amount(rejected.discount) + " · 블록 #" + rejected.block_no],
    ["매장 누적 사용", proof.shop_uses + "건", ""],
  ];
  for (const [i, s] of scenes.entries()) {
    const rail = scenes
      .map((v, j) => '<li class="' + (j === i ? "now" : "") + '"><i></i><span>' + v[2] + "</span></li>")
      .join("");
    await plate.setContent(
      '<html lang="ko"><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;width:1280px;height:720px;overflow:hidden;background:#f5f8fe;color:#14223a;font-family:"Malgun Gothic",sans-serif;letter-spacing:-.055em}header{position:absolute;left:65px;top:49px;display:flex;align-items:center;gap:22px}header img{width:112px}header span{font-weight:700;font-size:17px;color:#68788e;border-left:1px solid #cbd7e8;padding-left:20px}.actor{position:absolute;top:174px;left:68px;color:#195fdc;font-size:20px;font-weight:700}.title{position:absolute;top:212px;left:65px;font-size:53px;line-height:1.27;font-weight:800;white-space:pre-line;letter-spacing:-.075em}.explain{position:absolute;top:385px;left:68px;width:570px;line-height:1.65;word-break:keep-all;font-size:22px;color:#42536c}.rail{position:absolute;bottom:71px;left:68px;width:610px;display:flex;gap:10px;list-style:none;padding:0;margin:0}.rail li{flex:1;font-size:13px;color:#728399;font-weight:600;white-space:nowrap}.rail i{display:block;height:3px;background:#dae3f0;border-radius:3px;margin-bottom:9px}.rail .now{color:#165bde}.rail .now i{background:#246df0}.divider{position:absolute;left:714px;top:0;bottom:0;width:566px;background:linear-gradient(135deg,#e4efff,#d5e4fd)}.device{position:absolute;left:851px;top:23px;width:328px;height:674px;background:white;border-radius:19px;box-shadow:0 15px 60px #4c689333}.footer{position:absolute;bottom:24px;left:68px;font-size:12px;color:#63738a;letter-spacing:0}</style><div class="divider"></div><div class="device"></div><header><img src="data:image/png;base64,' +
        logo +
        '"><span>부산 로컬패스</span></header><div class="actor">' +
        s[2] +
        '</div><div class="title">' +
        s[3] +
        '</div><div class="explain">' +
        s[4] +
        '</div><ul class="rail">' +
        rail +
        '</ul><div class="footer">실행 화면 녹화 · 로컬 EVM 31337<br>여행 사진 · 부산광역시 / lumoplank / travel oriented · 이용 조건은 앱 사진 출처에 수록</div></html>',
    );
    if (i === scenes.length - 1) {
      await plate.addStyleTag({content: ".title{top:194px;font-size:47px}.explain{top:284px;width:560px}.outcome{display:grid;grid-template-columns:155px 1fr auto;align-items:center;min-height:70px;border-top:1px solid #d6dfea}.outcome span{font-size:21px}.outcome strong{font-size:30px;color:#14223a}.outcome small{color:#4a5d77;font-size:16px}.outcome:last-child{margin-top:8px;padding:0 16px;background:#e3edff;border:0;border-radius:12px}.outcome:last-child strong{color:#164bc0}"});
      await plate.locator(".title").evaluate((node, token) => { node.textContent = "쿠폰 #" + token + "의 사용 기록"; }, proof.receipt.token);
      await plate.locator(".explain").evaluate((node, rows) => {
        node.replaceChildren(...rows.map(values => {
          const row = document.createElement("div");
          row.className = "outcome";
          for (const [index, tag] of ["span", "strong", "small"].entries()) {
            const field = document.createElement(tag);
            field.textContent = values[index];
            row.append(field);
          }
          return row;
        }));
      }, closingRows);
    }
    await plate.screenshot({ path: path.join(scratch, "card-" + i + ".png") });
  }
  await plate.close();
}
export async function encode(scratch, evidence) {
  const list =
    "ffconcat version 1.0\n" +
    scenes.map((s, i) => "file 'card-" + i + ".png'\nduration " + (s[1] - s[0]) + "\n").join("") +
    "file 'card-5.png'\n";
  await writeFile(path.join(scratch, "cards.ffconcat"), list);
  const filename = path.join(evidence, "ITGO-55s.mp4");
  const options = { cwd: scratch, maxBuffer: 4 * 1024 * 1024, windowsHide: true };
  await run(
    installer.path,
    [
      "-y",
      "-hide_banner",
      "-loglevel",
      "error",
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      "cards.ffconcat",
      "-framerate",
      String(fps),
      "-i",
      "frame-%04d.jpg",
      "-filter_complex",
      "[0:v]fps=24,format=yuv420p[bg];[1:v]scale=312:658:flags=lanczos,setsar=1,fps=24[p];[bg][p]overlay=859:31:shortest=1,format=yuv420p",
      "-t",
      "55",
      "-r",
      "24",
      "-c:v",
      "libx264",
      "-preset",
      "fast",
      "-crf",
      "18",
      "-movflags",
      "+faststart",
      filename,
    ],
    options,
  );
  await run(
    installer.path,
    [
      "-y",
      "-loglevel",
      "error",
      "-ss",
      "25",
      "-i",
      filename,
      "-frames:v",
      "1",
      path.join(evidence, "poster.png"),
    ],
    options,
  );
  const check = await run(installer.path, ["-hide_banner", "-i", filename, "-f", "null", "-"], options);
  if (!/Duration: 00:00:55\.00/.test(check.stderr) || !/1280x720/.test(check.stderr))
    throw Error("Encoded duration or resolution mismatch");
  const ending = path.join(evidence, "ITGO-last-7s.mp4");
  await run(installer.path,
    ["-y", "-hide_banner", "-loglevel", "error", "-ss", "48", "-i", filename,
      "-t", "7", "-an", "-c:v", "libx264", "-crf", "18", "-preset", "fast", "-movflags", "+faststart", ending],
    options);
  const clip = await run(installer.path, ["-hide_banner", "-i", ending, "-f", "null", "-"], options);
  if (!/Duration: 00:00:07\.00/.test(clip.stderr)) throw Error("Closing clip duration mismatch");
}
