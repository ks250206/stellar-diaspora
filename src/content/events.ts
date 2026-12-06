import type { CardKey } from "../domain/types.ts";

export type DiscoveryReward =
  | { readonly kind: "card"; readonly key: CardKey }
  | { readonly kind: "resource"; readonly industry: number; readonly science: number }
  | {
      readonly kind: "card_and_resource";
      readonly key: CardKey;
      readonly industry: number;
      readonly science: number;
    }
  | {
      readonly kind: "local_boost";
      readonly industryDelta: number;
      readonly researchDelta: number;
      readonly archive?: boolean;
    };

export interface DiscoveryOption {
  readonly label: string;
  readonly detail: string;
  readonly reward: DiscoveryReward;
}

export interface DiscoveryStory {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly options: readonly [DiscoveryOption, DiscoveryOption, DiscoveryOption];
}

export const discoveryStories: readonly DiscoveryStory[] = [
  {
    id: "silent-civilization",
    title: "沈黙する文明",
    body: "赤色矮星の周囲に、誰も応答しない通信塔が整然と並んでいる。微弱な搬送波だけが恒星風に紛れていた。",
    options: [
      {
        label: "指向性応答を送る",
        detail: "応答手順を記録し、高等研究を獲得。",
        reward: { kind: "card", key: "science2" },
      },
      {
        label: "長期の受動観測",
        detail: "通信構造を解析し、指令拠点に科学力 +2。",
        reward: { kind: "resource", industry: 0, science: 2 },
      },
      {
        label: "軌道検疫と保留",
        detail: "安全距離を保ちつつ追加探査機を編成（恒星間探査船を獲得）。",
        reward: { kind: "card", key: "scout" },
      },
    ],
  },
  {
    id: "memory-of-oceans",
    title: "海の記憶",
    body: "氷殻の下から、潮汐周期に同期する微かな信号を受信した。自然現象とも人工物とも断定できない。",
    options: [
      {
        label: "氷殻貫通プローブを投下",
        detail: "生化学データを回収し、高等研究を獲得。",
        reward: { kind: "card", key: "science2" },
      },
      {
        label: "氷塊の希少鉱物を採掘",
        detail: "高効率工業を獲得。",
        reward: { kind: "card", key: "industry3" },
      },
      {
        label: "現地観測記録を保存",
        detail: "指令拠点に工業力 +1・科学力 +1。",
        reward: { kind: "resource", industry: 1, science: 1 },
      },
    ],
  },
  {
    id: "interstellar-letter",
    title: "星間の手紙",
    body: "古い無人探査機の外殻に、航路を刻んだ薄い金属板が残されていた。既知のカタログにはない座標が記されている。",
    options: [
      {
        label: "航路図を解読する",
        detail: "次期遠征用に恒星間探査船を獲得。",
        reward: { kind: "card", key: "scout" },
      },
      {
        label: "耐熱合金を分析する",
        detail: "高効率工業を獲得。",
        reward: { kind: "card", key: "industry3" },
      },
      {
        label: "座標系を全拠点へ照合",
        detail: "高等研究を獲得。",
        reward: { kind: "card", key: "science2" },
      },
    ],
  },
  {
    id: "two-dawns",
    title: "ふたつの夜明け",
    body: "連星の間を巡る惑星に長い春が訪れた。複雑な軌道共鳴が穏やかな気候帯を生み出している。",
    options: [
      {
        label: "居住候補地として詳細測量",
        detail: "軌道研究所を獲得。",
        reward: { kind: "card", key: "lab" },
      },
      {
        label: "軌道力学モデルを構築",
        detail: "指令拠点に科学力 +2。",
        reward: { kind: "resource", industry: 0, science: 2 },
      },
      {
        label: "衛星群の鉱脈を登録",
        detail: "指令拠点に工業力 +3。",
        reward: { kind: "resource", industry: 3, science: 0 },
      },
    ],
  },
  {
    id: "distant-dialect",
    title: "遠い方言",
    body: "先行探査機の音声記録には、地球ですでに失われた発音と語彙が保存されていた。時間の隔たりが言語を分岐させている。",
    options: [
      {
        label: "言語変遷アーカイブを作成",
        detail: "知識アーカイブを獲得。",
        reward: { kind: "card", key: "archive" },
      },
      {
        label: "通信プロトコルを標準化",
        detail: "高等研究を獲得。",
        reward: { kind: "card", key: "science2" },
      },
      {
        label: "周辺星域へ中継波を延長",
        detail: "恒星間探査船を獲得。",
        reward: { kind: "card", key: "scout" },
      },
    ],
  },
  {
    id: "mirror-sea",
    title: "鏡の海",
    body: "金属の平原が偏光した星の光を反射している。巨大な自然結晶面はそのまま光帆の反射材に転用できそうだ。",
    options: [
      {
        label: "反射材を切り出す",
        detail: "高効率工業を獲得。",
        reward: { kind: "card", key: "industry3" },
      },
      {
        label: "偏光スペクトルを研究",
        detail: "高等研究を獲得。",
        reward: { kind: "card", key: "science2" },
      },
      {
        label: "太陽帆の試験場にする",
        detail: "指令拠点に工業力 +2・科学力 +1。",
        reward: { kind: "resource", industry: 2, science: 1 },
      },
    ],
  },
  {
    id: "drifting-library",
    title: "漂流図書館",
    body: "軌道上の結晶格子には規則的な欠陥が並んでいる。長期保存に耐える無機記憶媒体の断片かもしれない。",
    options: [
      {
        label: "格子構造を複製する",
        detail: "知識アーカイブを獲得。",
        reward: { kind: "card", key: "archive" },
      },
      {
        label: "誤り訂正符号を抽出",
        detail: "高等研究を獲得。",
        reward: { kind: "card", key: "science2" },
      },
      {
        label: "母星系の軌道へ標本搬送",
        detail: "指令拠点に科学力 +2・工業力 +1。",
        reward: { kind: "resource", industry: 1, science: 2 },
      },
    ],
  },
  {
    id: "dark-garden",
    title: "暗い庭",
    body: "潮汐固定された惑星の薄明帯に、黒い膜状の生態系が広がり、ゆっくりと昼側の熱を夜側へ運んでいる。",
    options: [
      {
        label: "熱交換機構を模倣する",
        detail: "高効率工業を獲得。",
        reward: { kind: "card", key: "industry3" },
      },
      {
        label: "保護区として長期観測",
        detail: "高等研究を獲得。",
        reward: { kind: "card", key: "science2" },
      },
      {
        label: "現地軌道に調査拠点を予約",
        detail: "恒星間探査船を獲得。",
        reward: { kind: "card", key: "scout" },
      },
    ],
  },
  {
    id: "stellar-pulse",
    title: "恒星の拍動",
    body: "恒星風の周期に、自然な磁気活動からわずかに外れた空白がある。長期エネルギー利用の好機か、未知の現象か。",
    options: [
      {
        label: "磁場回収シミュレーション",
        detail: "指令拠点に工業力 +2・科学力 +1。",
        reward: { kind: "resource", industry: 2, science: 1 },
      },
      {
        label: "精密分光計を設置",
        detail: "高等研究を獲得。",
        reward: { kind: "card", key: "science2" },
      },
      {
        label: "安全航路のチャートを更新",
        detail: "恒星間探査船を獲得。",
        reward: { kind: "card", key: "scout" },
      },
    ],
  },
  {
    id: "first-arrivals-shadow",
    title: "先着した影",
    body: "着陸予定地の近傍で、自機より古い着陸痕を発見した。かつて送り出した別の系統か、それとも第三の航行者か。",
    options: [
      {
        label: "残存ビーコンを回収",
        detail: "高効率工業を獲得。",
        reward: { kind: "card", key: "industry3" },
      },
      {
        label: "推進剤痕跡を分析",
        detail: "指令拠点に科学力 +2。",
        reward: { kind: "resource", industry: 0, science: 2 },
      },
      {
        label: "航跡を追って次星系へ",
        detail: "恒星間探査船を獲得。",
        reward: { kind: "card", key: "scout" },
      },
    ],
  },
  {
    id: "comet-array",
    title: "彗星の列",
    body: "外縁天体が不自然なほど均等な間隔で並んでいる。重力アシストや資源補給線として設計された軌道に近い。",
    options: [
      {
        label: "氷と揮発性物質を回収",
        detail: "指令拠点に工業力 +3。",
        reward: { kind: "resource", industry: 3, science: 0 },
      },
      {
        label: "軌道配置の起源を解析",
        detail: "高等研究を獲得。",
        reward: { kind: "card", key: "science2" },
      },
      {
        label: "補給中継ルートを登録",
        detail: "高効率工業を獲得。",
        reward: { kind: "card", key: "industry3" },
      },
    ],
  },
  {
    id: "returning-song",
    title: "帰還の歌",
    body: "初期の送信波が星間塵の雲に反射し、何世代もの時を経て微弱なエコーとして戻ってきた。",
    options: [
      {
        label: "星間塵の地図を作成する",
        detail: "高等研究を獲得。",
        reward: { kind: "card", key: "science2" },
      },
      {
        label: "歴史記録として永久保存",
        detail: "知識アーカイブを獲得。",
        reward: { kind: "card", key: "archive" },
      },
      {
        label: "反射角から未探査星を推定",
        detail: "恒星間探査船を獲得。",
        reward: { kind: "card", key: "scout" },
      },
    ],
  },
];
