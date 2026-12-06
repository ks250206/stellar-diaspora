# Stellar Diaspora — ゲーム設計書 / Technical Design
> Version 0.1 · 2026-12-06 · Proposal / prototype specification
> Original single-player hard-SF deckbuilding civilization game.

## 0. 概要

**人類は、いつか一つの恒星の寿命に縛られなくなる。**

プレイヤーは一人の英雄や国家ではなく、地球から広がる知的文明の長期的な発展を導く。宇宙船を送り出し、未知の星系を発見し、人工居住区を建設し、技術を継承する。やがて文明はプレイヤーの直接操作を離れ、自ら発展・分岐・拡大する。

- Genre: single-player roguelite deckbuilding / engine building / exploration / civilization strategy.
- Platform: desktop-first browser game, responsive for tablets/mobile; GitHub Pages, offline-capable saves.
- Target run: 30 turns, approximately 30–45 minutes for MVP (test target, not measured).
- Initial hand 5, initial deck 10, two spendable currencies: 工業力 (I) and 科学力 (S).
- Inspirations: 『われらはレギオン』『一億年のテレスコープ』『死者の代弁者』以降のエンダーの旅、『老人と宇宙』の長い時間・遠い距離・未知の文明への好奇心。Dominion の循環デッキ、Race for the Galaxy の文明カード、Universal Paperclips の自律成長。固有設定・キャラクター・アートは流用せずオリジナル作品とする。

### Design pillars
1. **Small decisions, astronomical consequences.** 毎ターン5枚程度のカードを操作するだけで、結果が惑星から銀河規模へ拡大する。
2. **Deck to civilization.** カードを買うだけでなく、デッキから永久配置して文明の一部に変える。デッキ圧縮と盤面成長が同じ行為。
3. **Distance is time.** 航行・通信の遅延が戦略と物語を作る。研究した技術が銀河全体に即時反映されることはない。
4. **The unknown is a reward.** 探査で星系、現象、異質な知性、技術カードを発見する。
5. **Autonomy is victory.** 文明の独立は失点とは限らない。直接統制ではなく、知性・生命・知識の長期存続を目指す。

非目標: 4Xのユニット操作・艦隊戦・詳細な経済管理を再現しない。毎ターンの操作量は星系数と無関係に保つ。資源の種類・複雑な技術前提・ランダム災害をむやみに増やさない。MVPにオンライン対戦、サーバー、課金、LLM APIは不要。

## 1. 勝敗とシナリオ

初回はチュートリアル兼標準シナリオ「地球なき人類」をプレイ。30ターン終了時（または早期達成後の確認期間終了時）に判定する。

- 地球以外に自立した恒星系20以上。
- 独立した文明系統3以上（単なる名前違いでなく、別々の自立拠点を持つ）。
- 知識保存施設を持つ異なる星系5以上。
- 自動探査・現地生産・植民の連鎖を1つ以上成立させる。
- 最終確認: 地球を生産・指令・中継のネットワークから除外した仮想状態で、すべての要件を満たす。地球への依存を除いた上で自立が継続することを確認する。

自立の定義: 現地の生産能力・居住設備（生物文明の場合）または計算基盤（情報文明の場合）・知識保存があり、地球から補給しなくても維持できる状態。維持費を満たせない拠点は停滞し、自立数には含めない。絶滅（地球を含む全存続可能な文明拠点の喪失）または期限未達は敗北。遠征を失敗しても直ちにゲームオーバーにしない。

追加シナリオ（P1/P2）:
| Scenario | Win condition (provisional) | Main playstyle |
|---|---|---|
| Stellar Diaspora | 上記の自立条件 | 開拓・自治 |
| Von Neumann | 独立した3系統の自己複製網が継続拡大、30星系到達 | 自動化 |
| The Long Telescope | 5星系に観測所、長基線観測プロジェクトの完遂、結果受信 | 科学・通信 |
| Children of the Stars | 3異星文明と持続可能な相互通信・共存関係 | 外交 |
| Beyond the Sun | 太陽の将来の居住不能化前に異なる5星系へ生命・知識を継承 | 長期生存 |
| Stellar Engineers | 1恒星のエネルギー捕集率を所定値にし、大規模居住区を完成 | 巨大構造物 |

勝利点は補助。最終画面に達成条件、年表、最遠到達距離、文明系統樹、カルダシェフ指数、歴代の発見を表示する。ハイスコア・解禁は難易度別。メタ進行は選択肢の解禁を中心にし、単純な恒久的能力値ボーナスは避ける。

## 2. 1プレイの構造

### Turn loop
1. ターン開始: 山札から5枚引く（不足なら捨て札をseed付きでシャッフル）。恒久施設の生産・到着済み通信・発見報酬を受け取る。
2. 行動: 手札を好きな順に使用。資源カードをプレイ、施設を建設、船を派遣、研究カードを使用する。各カードは1ターン1回。手札のカードを選択し、必要な場合だけマップ上の対象をクリック。
3. 獲得: 公開市場5枠から工業力・科学力でカードを買う。MVPはターン中最大2枚。購入したカードは捨て札に入る。市場の空き枠は次ターンに補充。研究による新カードの解禁・発見報酬もこの段階で確認。
4. ターン終了: 未使用手札と通常プレイ済みカードを捨て札へ。永久配置、航行中、廃棄済みカードは戻さない。時間を進め、到着・通信・建設完了・自律行動を順に解決。重大なイベントは次ターン冒頭の報告キューへ。オートセーブ。
5. 勝敗判定。未終了なら次ターン。

初期デッキ: 基礎工業×5 (+2 I)、基礎科学×4 (+1 S)、惑星間探査船×1。初期地球は自立済み、太陽系内の開拓のみ可能。資源は繰越可とし、上限を設けないが市場購入数と現地建設スロットで成長を制御。工業力は物理的生産能力の抽象値であり瞬時に他星系に移動しない（§7）。科学力も知識が届いた範囲で利用する。

### Example
- T1: 工業3・科学2を引き、6 I / 2 Sを獲得。軌道工場（4 I）と核融合推進（2 I+2 S）を購入。
- T2–3: 軌道工場を引き、地球に恒久配置。核融合推進を研究して恒星間探査を解禁。
- T4–8: 探査船を派遣、到着後に最初の星系を発見。知識が地球へ届くと探索報酬の技術カードが使える。現地に工場と居住設備を設置。
- T9–20: 複数の星系に生産基盤を作る。近距離の安全な開拓、遠方への長期探査、巨大構造物への投資を選択。
- T21–30: 自律政策・自己複製技術を組み合わせ、個別操作から文明群の方針指定へ移行。地球がなくても拡大できるかを試す。

実際の到着ターンは距離・速度・時代ごとの年数から決まる。上の流れは説明用であって固定イベントではない。

## 3. 時代とシミュレーション時間

MVPは3時代・各10ターン。ゲームの年数はターン番号から決まる（技術進歩と年齢は別）。時代進行に技術解禁を組み合わせ、年代だけで研究が完了しないようにする。

| Era | Turns | Years per turn | Start–end | Focus |
|---|---:|---:|---|---|
| 太陽系開拓 | 1–10 | 25 | 2050–2300 | 生産、人工居住区、推進 |
| 恒星間航行 | 11–20 | 500 | 2300–7300 | 探査、移民、通信遅延 |
| 星間文明 | 21–30 | 10,000 | 7300–107300 | 巨大構造物、自治、複製 |

年数は調整対象。星系内航行は太陽系スケールのゲーム行動として抽象化し、恒星間航行は連続年で計算。各ターン境界までに生じる離散イベントを絶対時刻順に処理する。ターン長が変わっても進行中の船・通信の到着年は変えない。施設の定期出力はゲームバランス上「ターンあたり」の抽象値であり、物理的な年間出力とは区別する。物理的な成長率を使う将来モードでは別の時間正規化を採用。

初期設定では光速制限を守る。超光速航行・通信を含む speculative mode はP2以降の独立ルールセット。

## 4. カード設計

### Card taxonomy & lifecycle
| Kind | Use | Destination |
|---|---|---|
| Resource | 工業力・科学力の獲得 | 捨て札 |
| Technology | 技術解禁・航行/通信などの規則変更 | 研究済み領域（デッキ外） |
| Facility | 指定星系に恒久設置 | 盤面 |
| Vessel | 探査・移民・輸送・自己複製 | 航行中→現地設備/退役/帰還 |
| Policy | 自律行動の方針を指定 | 恒久政策スロット |
| Discovery/Event | 発見、短い選択、特別報酬 | ログ/獲得カード/廃棄 |

カードはカード定義と個別instanceを分ける。全instance IDは一意、山札・手札・捨て札・盤面・航行中・研究済み・廃棄のいずれか1領域にのみ属す。自動生成される探査機は通常手札に増殖させず、遠征・現地のオートメーション状態に変換する。

### Starter market and progression examples

数値はMVPの試案。購入コストと使用コストを分離し、二重徴収を避ける。基礎カード以外のカードは獲得時にコストを払う。追加建設条件・派遣費はカード本文に明記し、初期プロトタイプでは極力少なくする。

| Card | Cost I/S | Effect | Prerequisite |
|---|---:|---|---|
| 高効率工業 | 3/0 | +3 I、循環 | none |
| 高等研究 | 0/3 | +2 S、循環 | none |
| 月面基地 | 3/0 | +1 I/turn、恒久 | none |
| 小惑星採掘 | 4/0 | +2 I/turn、資源拠点 | 太陽系 |
| 軌道工場 | 4/0 | +2 I/turn、恒久 | none |
| 宇宙望遠鏡 | 3/1 | 候補星系2つの特徴を表示 | none |
| 核融合推進 | 2/2 | 恒星間航行を解禁 | none |
| 恒星間探査船 | 3/1 | 未知星系へ遠征 | 核融合推進 |
| 移民団 | 4/0 | 居住可能星系へ移住 | 探査済み |
| オニールシリンダー | 6/2 | 不毛星系でも居住・人口維持可能 | 現地工業 |
| 自動造船所 | 6/2 | 予算・クールダウン内で自動探査船生産 | 軌道工場 |
| 自己複製プローブ | 8/4 | 到着先で現地材料を用い次世代を建造 | 自動造船所 |
| 知識アーカイブ | 2/3 | 文明の知識を現地保存 | 現地研究 |
| 恒星間レーザー網 | 4/3 | 通信容量・到達範囲増加、光速は不変 | レーザー通信 |
| 自律憲章 | 2/4 | 拠点の自治・分岐を許容 | 自立拠点 |
| ダイソンスウォーム計画 | 10/6 | 多段階エネルギー捕集プロジェクト | 自律建設 |

市場の枯渇を避けるため基礎工業・科学は常設選択肢。公開市場の候補は解禁カードからseed付き抽選。各時代に最低1つの進行に必要なカードが出る保証を設け、悪い抽選だけで必敗にしない。不要な初期カードを除去する「技術刷新」行動を実装する（ターンに1枚まで、コストはテストで決める）。研究カードは一度限り、重複購入不可。施設は再購入可能。星系ごとの建設スロット・現地材料・遅延が無限コンボを抑える。

## 5. 銀河・星系・探索

- 地球と太陽系から開始。星系はseedから決定的に生成する。実在の近傍恒星名・距離を一部固定し、遠方は架空。距離は3D座標から計算し、描画距離とゲーム距離は一致させる。
- 星系カード: 星型（G/K/M等）、資源量、居住可能性、科学的価値、危険、未知のシグナル、拠点状態。必要な情報は探査・観測で段階的に公開。
- State: unknown → observed → surveyed → outpost → selfSustaining。独立は別のcivilizationId / autonomy状態とし、拠点段階と混同しない。
- 望遠鏡: 候補の情報を得る。探査船: 現地へ移動して調査。移民船: 住民を輸送。建設機: 現地施設を作る。探査だけでは自立拠点にならない。
- 現地到着と地球側の結果確認を分ける。全知のUIを避ける。未受信の情報は推測・航行中マーカーのみ。観戦用の最終年表では真のイベント時刻を表示可能。
- イベントは数値報酬だけでなく、3択程度の短いオリジナルSF物語。例: 沈黙する文明（接触、長期観測、保留）、後発船による先着、地球と異なる言語、過去の探査機との再会。
- Event reward は事前にseedから決まる。リロードで引き直せない。未知の危険を完全にランダムな即死にはしない。

MVP: 近傍の固定数星系＋seed生成、上限128星系、最大3文明系統、探索イベント12件程度。P1/P2で銀河のセクター集約と1,000〜10,000+星系へ拡張。数値はパフォーマンス測定後に変更する。

## 6. 技術体系 — 制約の解除

技術カードは単なる数値上昇でなく、行動制約の変更を主目的とする。

### 6.1 巨大構造物
| Structure | Unlock / prerequisites | Gameplay function |
|---|---|---|
| スタンフォード・トーラス | 初期宇宙建設 | 小規模回転居住区 |
| オニールシリンダー | 回転居住技術・現地材料 | 居住可能惑星がない星系でも生活可能 |
| 自律型軌道工場 | ロボット製造・採掘 | 現地生産・自己複製の基盤 |
| ダイソンスウォーム | 自律工場・大規模採掘 | 段階的に恒星光を回収。工業能力・電力上限が増える |
| ダイソン球（剛体殻） | speculative mode の超材料・能動安定化 | 極端に高い捕集・構造制御。通常のスウォームとは別物 |
| リングワールド | 高強度材料・能動軌道安定化 | 大規模な人工居住域。巨大な材料費 |
| マトリョーシカブレイン | 恒星捕集設備・計算技術 | デジタル知性を維持する計算基盤 |
| 恒星エンジン | 恒星光利用・長期軌道制御 | 恒星系を長期的に移動、災害回避 |
| ブラックホールエネルギー施設 | 超長期シナリオ、相対論的工学 | 恒星寿命以降の生存・計算資源 |

建設は多段階 project。小惑星採掘→自律工場→発電衛星量産→恒星捕集率1%/10%/50%/目標値、と進む。必要な材料は現地供給、進捗は設置した工場数・建設時間・恒星のエネルギー上限で決まる。恒星捕集率は0〜1で管理。巨大構造物に単独のカード1枚だけで瞬時完成する能力は与えない。

剛体ダイソン球・リングワールドの構造強度や安定性は未解決であるため、硬い科学的事実として扱わない。オニールシリンダー、ダイソンスウォームを基本ハードSFモードの中核とする。リングワールドは高度仮説技術フラグ、剛体球・超光速は明示的な speculative mode。MVPはオニールシリンダーとスウォームまで実装し、残りを設計データと拡張計画に含める。

### 6.2 推進方式
推進方式と船体タイプを独立に定義する。速度・最大積載量・航続/燃料・建造コストを持つがMVP UIは「速度・輸送能力・コスト」の3指標に絞る。

| Propulsion | Role / assumed cruise speed |
|---|---|
| 化学ロケット | 太陽系内のみ |
| イオン・原子力電気推進 | 太陽系内の無人貨物・長期運用 |
| ソーラーセイル | 低速、現地の恒星光利用 |
| レーザーセイル | 小型無人探査、0.2c（仮定） |
| 核融合推進 | 大型船、0.05–0.1c（仮定） |
| 反物質推進 | 高速・高コスト、0.5c（仮定） |
| ビーム推進網 | 既設拠点からの加速・輸送、0.3c（仮定） |
| 相対論的推進 | 0.9–0.999c（高度仮説技術） |
| ワープ / ワームホール | speculative mode only |

船体: 無人探査機、世代宇宙船、冷凍睡眠船、胚移民船、自己複製機、デジタル知性船、ワールドシップ。無人船と有人船は別の居住・輸送条件。組み合わせは明示的互換表で制限する（例: 小型レーザーセイルに巨大世代船を載せない）。

### 6.3 相対論・航行
地球/銀河の近似共通座標時刻 t、距離 d [ly]、速度比 beta=v/c。
- 巡航モデル: travelYears=d/beta、properYears=travelYears * sqrt(1-beta²)。
- 到着報告の最短受信年: departureYear+travelYears+d（通信距離がdの場合）。
- 実際の加速・減速、重力、燃料質量は初期モデルで省略し、仮定を画面で明示。betaは0より大、1未満。実在する推進技術の性能を保証する数値ではない。
- 出航時に速度・目的地・到着年を確定。研究後も航行中の船は自動的に高速化しない。後から出発した高速船が先着する場合、イベントを発生可能。
- 光速制限に反する描画・移動・通信は不可。超光速ルールセットは別の実装とセーブ識別子を持つ。

### 6.4 通信
| Technology | Effect |
|---|---|
| 電波通信 | 基礎データ・指令 |
| レーザー通信 | 通信容量増大、指向性 |
| 中継局・恒星間通信網 | 到達範囲拡張、迂回経路、信頼性向上 |
| 自律通信AI | 通信待ちの間に現地で意思決定 |
| 恒星規模アンテナ・重力レンズ通信 | 遠距離の微弱信号を受信 |
| 人格データ転送 | 受信側に計算基盤があればデジタル知性を複製/転送 |
| アンシブル | speculative mode only |
| ワームホール通信 | speculative mode only |

物質輸送網と情報ネットワークは独立。通信の基本時間は伝播距離/c + 中継/処理/容量による追加待ち時間。レーザー・中継で光速そのものは速くならない。量子もつれを超光速通信として採用しない。星系で研究が完了した場合、その技術を使えるのは発明した場所と、情報を受信済みの場所のみ。デッキに現れる新技術カードも、この通信到着によって解禁する。プレイヤーの遠隔指令も遅延を持つ。自治拠点は現地ルールで先に活動できる。

### 6.5 エネルギーと文明規模
工業力・科学力は操作資源。人口・居住容量・電力・計算容量・恒星捕集率・自立星系数は結果/制約の指標であり、追加の毎ターン手動管理資源にはしない。
- カルダシェフ連続指数の参考表示: K=(log10(P[W])-6)/10。I〜III型の境界はこの正規化に合わせる。発電設備の利用出力のみ合計し、二重計上しない。Pが0の場合は未定義表示。
- 数値規模が大きい場合は対数表示、整数集約・安全な上限で扱う。物理シミュレータを標榜しない。

## 7. 資源・自律化・文明分岐

### Local resources, simple controls
工業力は拠点ごとの局所ストック。科学力も研究/利用可能な知識の範囲で管理する。MVPでは直接操作する拠点を一度に1つの「指令拠点」とし、手札の資源カードはその拠点（初期は地球）で生産。プレイヤーが選ぶ他拠点への指令はメッセージとして送信。購入は指令拠点の予算から行い、配置先が遠隔ならカードの設計/指令が届き現地資源で実行できる時点まで予約状態。現地予算不足時は保留し、事前UIで必要量・到着・実行見込みを示す。遠隔の現物は輸送イベントを経る。グローバルUIの合計値は統計であって利用可能資源とは区別。

### Automation
各拠点に開拓・研究・居住・建設・保存の政策（最大1〜2個）を設定。政策カードの配置によって自動処理を解禁する。自動行動はプレイヤーの手札を消費しない。MVPのターンあたりの自動行動予算・スロットは固定し、長い時代への移行で無制限反復しない。
1. 現地維持と備蓄を確保。
2. 施設の出力と政策に従い予算を割り当て。
3. 隣接する未開拓星系を候補に、距離・資源・危険・既存予約を考慮して遠征を予約。
4. 航行・到着・現地建設後、自立した場合のみ次世代を開始。
5. 出来事を要約してプレイヤーに報告。

成功した自律ループ: 小惑星採掘→工場→造船所→自己複製探査機→新星系の採掘/工場。同一の星系を二重予約しない。複製には現地材料、時間、技術、空き星系が必要。文明拡大は指数的な区間を持つが有限の資源・距離・空間で飽和する。対数成長グラフと次世代到着予測を表示する。毎ターン星系数が倍増すると保証しない。

### Civilizations
通信遅延や自治政策に応じて独立した文明系統が生じる。文明は parentId、独立年、保持技術、拠点群、自律政策、相互通信関係を持つ。独立により直接操作可能範囲・資源の自由利用が減る一方、存続リスクが分散し自律拡大が進む。情報生命体化、適応進化、思想分岐はイベント/政策で表現。MVPでは分岐条件を透明にし、プレイヤーが自治憲章を選択した時に自立拠点の分岐を実行。P1で時間遅延・進化イベントに拡張。

## 8. UI/UX

Desktop layout:
- Top: 年代/ターン、時代進行、勝利条件の要約、通知。
- Left: 指令拠点の I/S、文明全体の人口・生産・拠点数、カルダシェフ指数、目標。
- Center: ズーム/パン/回転可能な3D恒星地図。星系の種別と状態をアイコンで表示。航路は実線、通信は破線。船・通信の到着予定、探索境界。マップ上で対象を選ぶ。
- Right: 選択星系の既知情報、施設、現地予算、情報受信時刻、建設/探査の予約、関連カード。
- Bottom: 手札5枚、山札/捨て札/永久配置、カード市場タブ、ターン終了。
- Secondary: 技術図鑑、年表、文明系統樹、巨大構造物の進捗・個別ビジュアル、航行/通信キュー。
- Mobile: 星図＋手札優先、サイドバーはドロワー/ボトムシート。横スクロールに依存せず主要操作が可能。

デザイン指針: https://vercel.com/design.md を採用。Geist / Geist Mono、明瞭なタイポグラフィ、ニュートラルなダーク基調、薄い境界、整然としたグリッド、適切な余白。工業・科学・警告・航路に限定した色。宇宙のビジュアルは3D星図・カードアートに集中し、コントロールは落ち着いた外観。過剰なネオン・影・ガラス表現、装飾的カード群を避ける。既存の概念画はレイアウトの参考で、実装では資源2種・30ターンなど本書を優先する。カードは名称・種別・コスト・一文の効果を上部で理解できるようにする。日本語を初期言語、i18n辞書分離で英語拡張。

カードのプレイ可能性・対象・必要コストを明示。無効な操作の理由を表示。ターン終了前に未使用の重要行動を控えめに通知。Undoは公開されていないカードやイベントを見ていない範囲のみ許可する（MVPは確認/キャンセル優先）。キーボード操作、フォーカス可視化、色に依存しない記号、reduced motion、2Dフォールバック。アートはオリジナル/ライセンス確認済み素材のみ。MVPはSVG/CSSと手続き生成プレースホルダーで機能を完成させる。

## 9. 技術スタック・デプロイ

既存の開発標準（phase-optimization-poc 等）に合わせる。
| Layer | Choice |
|---|---|
| Development & CI runtime | Node.js 26.x |
| Package manager | pnpm 12.x |
| Unified toolchain | Vite+ (vp; Vite, Vitest, Oxlint, Oxfmt) |
| App | Vite + React + TypeScript strict |
| UI | Tailwind CSS + CSS variables, Geist/Geist Mono |
| Galaxy | Three.js, WebGL renderer (2D/SVG fallback) |
| State | Pure reducer/state machine; React adapter, Zustand optional only if needed |
| Tests | Vitest, Playwright E2E |
| Persistence | IndexedDB, JSON export/import |
| Compute | Pure TypeScript; Web Workers if profiling justifies |
| CI & hosting | GitHub Actions / GitHub Pages |

Vite+とViteを別々のビルドシステムとして重複導入しない。Node 26 / pnpm 12を指定ターゲットとし、実装時に公式対応状況・インストール・native依存をCIで確認し、利用できるexact patchを .node-version、packageManager、pnpm-lock.yamlに固定。無断でダウングレードしない。vp check/test/build または公式に対応する同等scriptsを採用。ブラウザ実行時にはNode/pnpm不要。

GitHub Pages: project site base=/stellar-diaspora/、単一SPAまたはhash routing。外部API、サーバー、DB、認証は不要。ビルド時にフォント/必要アセットを取り込み、CDN依存を避ける。Web Workerは new Worker(new URL(..., import.meta.url), { type: 'module' })。通常のWorker/転送バッファにCOIは不要。SharedArrayBufferが必要と測定された場合のみ coi-serviceworker を評価し、非対応時は通常のWorkerにフォールバック。Unkernel/WASMを初期から導入しない。純TSの限界が測定された場合にRust/WASM等を検討。

Pages CI: main push, workflow_dispatch。Node/pnpmセットアップ、frozen lockfile、型/format/lint/test/build、distをupload-pages-artifact、deploy-pages。deploy jobだけpages:write/id-token:writeを付与。Repository SettingsでPages sourceをGitHub Actionsにする。公開先（設定とデプロイ完了後）: https://ks250206.github.io/stellar-diaspora/ 。本書の追加だけではデプロイされない。

## 10. Architecture and domain model

```
src/
  app/                 # routes, shell, providers
  domain/
    cards/             # CardDefinition, CardInstance, effects, validation
    galaxy/            # StarSystem, exploration, spatial index
    civilization/      # settlements, economy, policies, lineage
    physics/           # units, flight, communication
    simulation/        # reducer, event queue, turn resolution, RNG
    scenarios/         # rules, goals, victory predicates
  content/             # typed card catalog, tech graph, events, localization
  application/         # command dispatch, selectors, worker bridge
  features/
    hand/ market/ galaxy-map/ system-inspector/
    technology/ megastructures/ timeline/ civilization-tree/
  rendering/           # Three.js buffers/instancing, camera, 2D fallback
  persistence/         # IndexedDB, migrations, import/export
  styles/              # Tailwind, tokens, Geist
  workers/             # simulation worker
  tests/
public/
.github/workflows/pages.yml
DESIGN.md
```

Game simulation is UI-independent. Pure functional core, imperative shell. strict, noUncheckedIndexedAccess, exactOptionalPropertyTypes. readonly domain values, discriminated unions and exhaustive switches; avoid class hierarchies for card effects, global mutable state and arbitrary eval. A typed effect interpreter allows data-driven cards, not one-off UI logic.

```ts
type Resource = Readonly<{ industry: number; science: number }>;
type CardEffect =
  | { kind: 'gain'; resource: Resource }
  | { kind: 'unlock'; techId: TechId }
  | { kind: 'install'; facilityId: FacilityId }
  | { kind: 'launch'; vesselId: VesselId }
  | { kind: 'setPolicy'; policyId: PolicyId }
  | { kind: 'startProject'; projectId: ProjectId };
type ScheduledEvent =
  | { kind: 'arrival'; atYear: number; missionId: MissionId; seq: number }
  | { kind: 'message'; atYear: number; messageId: MessageId; seq: number }
  | { kind: 'construction'; atYear: number; projectId: ProjectId; seq: number };
type Command =
  | { kind: 'playCard'; cardId: CardInstanceId; target?: SystemId }
  | { kind: 'buyCard'; cardId: CardDefinitionId }
  | { kind: 'chooseEvent'; eventId: EventId; choiceId: string }
  | { kind: 'endTurn' };
type Transition =
  | { ok: true; state: GameState; events: readonly DomainEvent[] }
  | { ok: false; reason: RuleViolation };
function reduce(state: GameState, command: Command): Transition;
```

上記はインターフェース案。IDはbranded types、単位はly/year/betaを別型または命名で区別。GameState: schemaVersion, seed & rngState, scenarioId, ruleset, turn, year, phase, card zones, market, system registry, civilization registry, tech knowledge by system, missions, messages, projects, event queue, history, metrics. DomainEventはカードプレイ、研究、到着、受信、建設、分岐などの発生事実。画面はselectorを用いて現在の認識範囲の投影を読む。選択中の星系やカメラ位置はUI stateでゲーム判定から分離。

同一seed・同一commandsで同じ結果になるようにPRNGを固定（例: xoshiro128**の32-bit実装と既知テストベクトル）。Math.random、Date.now、描画FPSをゲーム判定に使わない。同時刻イベントは (atYear, kindPriority, seq) の安定順で処理。予約重複、予算不足、カード消失などは明示的Result。イベント解決は時間境界まで進め、即時循環に上限と検出を設ける。報告キューは要約し、必要な選択だけ次ターンに表示。プレイヤー選択を要する現地イベントは現地方針または受信後の指令で処理する。

### Performance
MVPの128星系ではメインスレッドで測定し、長いイベント処理をWorkerへ移行。Workerはcommand/request IDとsnapshot versionで競合を防ぐ。Three.jsはPoints/InstancedMesh、BufferGeometry、バッチした航路、LOD、可視範囲カリング。星ごとにReact componentを作らない。マップの位置・星系IDはドメインから取得し、3D描画をシミュレーションの真実にしない。P1で空間インデックスとセクター集約、数千拠点のイベント処理を導入。目安: desktopで60fps、モバイルで30fps、MVPターン処理p95<100ms（基準環境を計測時に記録）。達成済みとはみなさない。

### Save / replay
IndexedDBのsave slots、turn-boundary autosave、JSON export/import、schema version migrations。seed + command log + snapshotで再現可能。インポートはruntime schema validation、サイズ上限、旧版マイグレーション、破損時のエラー表示。生のJSONを実行しない。セーブに外部キーや個人情報を保存しない。デプロイでIndexedDBを初期化しない。

## 11. Balance and testing

まずはカードを大量に作らず、数字・コスト・待ち時間を調整して一周の体験を成立させる。目標:
- 初回2分以内に資源カード→購入→次の循環が理解できる。
- 初回10分前後で最初の恒星間派遣ができる（seedやプレイで変化）。
- 自動化・開拓・巨大構造物がそれぞれ意味を持ち、単一の即時最適戦略に固定されない。
- 30ターン目までに自律化の達成感があり、1ターンの操作回数は序盤と終盤でほぼ一定。
- 遠距離の待ち時間がただの待機にならないよう、並行した研究・探査・建設を用意。
- 地球依存の文明と分散自立した文明を、同じ拠点数でも明確に区別できる。
- 自律化が強すぎて後半が完全放置にならないよう、遠征先・方針・科学プロジェクトの選択を残す。

Unit tests: card zone invariants、購入/支払い/不正target、shuffle determinism、技術解禁の局所性、工業の瞬間移動禁止、航行と通信遅延、後発先着、時代境界、イベント同時刻順序、資源の非負、自己複製の前提と予約排他、捕集率上限、地球除外勝利判定、セーブmigration/replay。
Property/invariant tests: seedを変えた複数run、各カードIDの排他所属、過去へのイベント禁止、beta範囲、全イベントの因果関係、文明系統の循環禁止、同一コマンド履歴の同一最終状態、オートメーション上限。
Simulation: headless bot（工業優先、科学優先、開拓優先、ランダム、自己複製優先）を複数seedで走らせ、初派遣・自立・目標達成の時期、行動数、購入回数、成長曲線、勝率を比較。botの勝率は人間プレイの面白さの代替にしない。
E2E: new game→購入→循環→派遣→到着→保存→reload→同一状態、モバイル/キーボード、GitHub Pages base path、2D fallback。
Playtest: 5〜10人で説明なし/説明ありの理解時間、最初の発見、判断に悩む場面、終盤の達成感、プレイ時間を計測。カード・ターン・資源の追加より先に基本ループを調整する。

## 12. Milestones

### P0 — playable vertical slice
- Repo scaffold, Node26/pnpm12/Vite+/React/TS/Tailwind, CI/Pages.
- Pure deterministic domain + card engine + 30 turn timeline.
- 10 initial cards, 18〜24 definitions, 5 market slots, simple tutorial.
- 3D galaxy map + 2D fallback, 128 stars max, discovery cards/events, basic messages and missions.
- Solar-system expansion, interstellar fusion travel, O'Neill habitats, autonomous factories, self-replicating probes, staged Dyson swarm, archive and autonomy.
- Standard victory, defeat and final history, save/load. All invariants and E2E happy path pass.
- Initial target: at least one reproducible winning seed via intentional deckbuilding; no impossible guaranteed-starter path. Actual balance tuned after testing.

### P1 — content and strategy
- More distinct ship types and propulsion, laser relay, digital civilizations, alternative victory scenarios, expanded events/techs.
- Multiple civilization lineages, communication delays with local knowledge, large-map clustering, queue inspector, detailed megastructure progress/visuals.
- 50–80 card definitions after core is validated. Balance tools, simulation reports and UX refinements.

### P2 — grand-scale SF
- Ringworld, Matrioshka brain, stellar engines, black hole energy, multi-sector simulation, long-time scenarios.
- Separate speculative physics ruleset with rigid Dyson shell, exotic materials, warp/ansible/wormhole technologies.
- Scenario/editor and replay sharing via files, challenge seeds, optional metaprogression. No external server unless explicitly justified.

### Open decisions
All card counts, costs, growth thresholds, era lengths, victory counts and performance targets are proposals, not playtested facts. The biggest risks are deterministic runaway automation, too-long research setup, communication delays feeling like UI lag, and spreadsheet-like colony management. Prioritize testing the five-card core loop before adding content. No paid assets, backend or network services selected. No implementation, builds or deployment have been performed by writing this document.

## References / conventions
- Repository: https://github.com/ks250206/stellar-diaspora
- Prior stack reference: https://github.com/ks250206/phase-optimization-poc/blob/main/DESIGN.md
- Vercel design guidelines: https://vercel.com/design.md
- Vite+: https://viteplus.dev/guide/
- Vite static deployment: https://vite.dev/guide/static-deploy.html
- pnpm: https://pnpm.io/installation
- Three.js: https://threejs.org/docs/
