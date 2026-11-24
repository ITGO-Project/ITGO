import Link from "next/link";
import { ArrowLeft, ArrowUpRight } from "lucide-react";

const photographs = [
  {
    label: "해운대 해변",
    creator: "부산광역시",
    file: "busan-coast",
    original: "https://commons.wikimedia.org/wiki/File:Busan_City_Haeundae_Beach_KOGL_(01).jpg",
    license: "공공누리 제1유형",
    conditions: "https://www.kogl.or.kr/info/licenseType1.do",
  },
  {
    label: "광안대교 야경",
    creator: "lumoplank",
    file: "gwangalli-night",
    original:
      "https://commons.wikimedia.org/wiki/File:Gwangan_Bridge_and_Gwangalli_Beach_-_Gwangalli2721.jpg",
    license: "CC0 1.0",
    conditions: "https://creativecommons.org/publicdomain/zero/1.0/",
  },
  {
    label: "이기대 산책로",
    creator: "travel oriented",
    file: "igidae-walk",
    original: "https://commons.wikimedia.org/wiki/File:Igidae_Trail_in_Busan.jpg",
    license: "CC BY-SA 2.0",
    conditions: "https://creativecommons.org/licenses/by-sa/2.0/",
  },
];
export default function PhotoCredits() {
  return (
    <>
      <header className="app-header">
        <div className="header-inner">
          <Link href="/" className="head-link">
            <ArrowLeft size={16} />
            코스 탐색
          </Link>
        </div>
      </header>
      <main className="content narrow photo-credits">
        <div className="title-block">
          <h1>여행 사진 출처</h1>
          <p>부산 코스에서 만나는 풍경을 촬영한 분들입니다.</p>
        </div>
        <section className="card">
          {photographs.map((p) => (
            <div className="source-photo" key={p.file}>
              <img src={"/photos/" + p.file + "-160.webp"} alt={p.label} />
              <div>
                <strong>{p.label}</strong>
                <small>{p.creator}</small>
                <p>
                  <a href={p.original}>
                    원본 <ArrowUpRight size={12} />
                  </a>
                  <a href={p.conditions}>{p.license}</a>
                </p>
              </div>
            </div>
          ))}
        </section>
        <p className="muted">
          풍경 사진은 WebP로 변환하고 화면에 맞게 크기와 구도를 조정했습니다. 이기대 사진의 파생
          이미지에도 CC BY-SA 2.0을 적용합니다.
        </p>
        <section className="card">
          <h2>가맹점 이미지</h2>
          <p className="muted">
            갈비집 A, 카페 B, 소품점 C는 실증 시나리오의 가게입니다. 세 가게의 공간과 메뉴·상품 이미지는
            잇고가 이 기획에 맞춰 AI로 제작했습니다. 쿠폰에 들어간 세 판화풍 삽화도 해운대,
            광안리, 이기대의 풍경과 각 가게의 상품을 조합해 제작했습니다.
          </p>
        </section>
      </main>
    </>
  );
}
