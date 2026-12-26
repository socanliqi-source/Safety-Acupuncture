# Safety-Acupuncture｜安全な鍼治療 3D

視覚障害のある理療科の学習者を含む利用者に向けた、鍼灸の解剖学的理解を支援する3D学習アプリの教育用試作です。

## 試作版 v0.1 — 督脈12穴

- GV3〜GV14の経穴位置候補をZ-Anatomyの骨格・体表モデルで確認
- 骨格／体表／骨性基準点を切り替え
- 背面・側面、回転、拡大・縮小、経穴の選択
- 高コントラスト表示、キーボード操作、経穴一覧の読み上げ対応を意図した設計
- 単一HTMLで起動、外部ライブラリやサーバーへの問い合わせ不要

**すべての経穴は自動算出された未検証の候補です。臨床判断や刺鍼の位置・角度・深度決定には使わないでください。**

## 起動と開発

ブラウザーで `index.html` を開いてください。GitHub Pagesでは main ブランチのルートを公開対象にします。
`gv-points.json` に12穴の座標候補・算出根拠を保存しています。3Dメッシュおよび実行時の座標データはHTML内に埋め込まれています。元資料全文や元のBlenderモデルは収録していません。

算出法：上下の棘突起後方端の高さの中間に対応する正中体表位置を後方から投影。骨性基準点は上下の後方端の中点です。実際の棘突起間の陥凹・体表位置は未検証です。Blenderワールド座標（X: 左右、Y: 前後、Z: 上下、m相当）を利用。

開発中の検査：12穴・74メッシュ、座標・基本UI操作のプログラム検査。実機・スクリーンリーダーでの包括的な確認は未完了。

## 協力者募集

[Issues](https://github.com/socanliqi-source/Safety-Acupuncture/issues) から、以下をご報告いただけると助かります。
- 対象経穴（例：GV9 至陽）
- 位置のずれや解剖学上の懸念
- モデルの視認性、操作性、読み上げの問題
- 使用端末・ブラウザー・支援技術（任意）

患者や生徒の個人情報、臨床情報は投稿しないでください。

## 出典とライセンス

- Z-Anatomy — CC BY-SA 4.0（2026年12月時点で取得したモデル）。人体モデル・解剖：Kousaku Okubo、Gauthier Kervyn。
- BodyParts3D — The Database Center for Life Science — CC BY 4.0。
- [Z-Anatomy](https://www.z-anatomy.com/) / [モデルリポジトリ](https://github.com/Z-Anatomy/Models-of-human-anatomy) / [Z-LICENSE](https://docs.google.com/document/d/1peWW_7IiVgTTAwcI_auv38YSJ6qGWRuTMxzzhkRpXIk/edit)
- 経穴部位の照合：提供された『経絡経穴概論』38–44頁。書籍本文・画像は配布しません。
- 改変内容：骨格・体表の部分抽出、メッシュ簡略化、位置候補の算出、Webビューアの作成。
- アプリのソースコードと改変モデル・座標データは [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) に従います。2027年以降の新しいZ-Anatomyデータ等、異なるライセンスが適用される素材を追加する場合は個別条件を確認します。
