import type { Shop } from "@/lib/api";
const lands = ["imgA", "imgA1", "imgB", "imgB1", "imgC", "imgC1"];
const locs: Record<number, [number, number]> = {
  1: [68.93, 26.96],
  2: [33.21, 36.09],
  3: [29.29, 73.04],
};
export default function CoastMap({ stops, select }: { stops: Shop[]; select?: (s: Shop) => void }) {
  return (
    <div className="coast-map" aria-label="부산 해안 코스 지도">
      <div className="map-art">
        <img alt="" className="map-base" src="/map/imgGroup.svg" />
        {lands.map((name, i) => (
          <img
            src={"/map/" + name + ".svg"}
            className={"land " + (i % 2 ? "top" : "")}
            key={name}
            alt=""
          />
        ))}
      </div>
      {stops.length === 3 && <img className="route-line" alt="" src="/map/img.svg" />}
      {stops.map((shop) => {
        const [x, y] = locs[shop.id];
        return (
          <button
            key={shop.id}
            className="map-marker"
            style={{ left: x + "%", top: y + "%" }}
            onClick={() => select?.(shop)}
            aria-label={shop.name + " 지도 정보"}
          >
            <img src="/map/imgA2.svg" alt="" />
            <b>{String.fromCharCode(64 + shop.id)}</b>
            <span>{shop.area}</span>
          </button>
        );
      })}
      <span className="map-credit">부산 동부 해안 · 코스 안내도</span>
    </div>
  );
}
