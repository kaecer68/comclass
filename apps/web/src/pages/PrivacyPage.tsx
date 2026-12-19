import { Link } from 'react-router-dom';

export function PrivacyPage() {
  return (
    <main className="min-h-dvh bg-surface-canvas px-5 py-8 text-text-primary md:px-8">
      <article className="mx-auto max-w-3xl space-y-5">
        <p>
          <Link to="/" className="text-accent-primary underline underline-offset-4">
            ← 回 ComClass
          </Link>
        </p>
        <h1 className="text-title font-bold">ComClass 隱私權與客服告知</h1>
        <p className="text-body text-text-secondary">
          本頁說明 ComClass 頁面上的客服 Widget 與 AI 問答如何處理你的資料。更新日期：2026-12-19。
        </p>

        <section className="space-y-2 rounded-card border border-border-subtle bg-surface-panel p-5">
          <h2 className="text-title font-semibold">客服 Widget 與對話紀錄</h2>
          <p className="text-body text-text-secondary">
            頁面右下角的客服按鈕由 AI-Public／詹博凱營運的 support-hub 提供。開啟或使用客服時，你輸入的問題、AI
            回覆、所在頁面 URL 與必要的連線資訊（IP 用於限流與安全）會傳送到 support-hub 自架 API，並保存於對話紀錄。
          </p>
          <p className="text-body text-text-secondary">
            若你已登入 ComClass，系統可能透過本站短效 context token 取得你的站內使用者識別碼（及既有 email，若有），用於查詢你本人的唯讀狀態；不會要求或記錄密碼、完整卡號、銀行帳號或身分證字號。
          </p>
        </section>

        <section className="space-y-2 rounded-card border border-border-subtle bg-surface-panel p-5">
          <h2 className="text-title font-semibold">AI 回覆與第三方處理</h2>
          <p className="text-body text-text-secondary">
            AI 回覆會將當下必要的對話內容與 ComClass 公開客服文件片段傳送給第三方語言模型（目前為
            DeepSeek-Flash，經本平台 Mac Mini 上的 LiteLLM 轉送；處理地點可能位於我國境外），僅用於產生該次回覆，不用於廣告或訓練模型。
          </p>
        </section>

        <section className="space-y-2 rounded-card border border-border-subtle bg-surface-panel p-5">
          <h2 className="text-title font-semibold">保存期限與你的權利</h2>
          <ul className="list-disc space-y-1 pl-5 text-body text-text-secondary">
            <li>對話與訊息：最後活動後 180 天刪除。</li>
            <li>工單：結案後 12 個月刪除。</li>
            <li>限流與安全紀錄：30 天內清除。</li>
            <li>
              查詢、更正、刪除或停止利用：請寄客服信箱{' '}
              <a href="mailto:support-comclass@ai-public.win" className="text-accent-primary underline underline-offset-4">
                support-comclass@ai-public.win
              </a>
              ，並註明請求內容。
            </li>
          </ul>
          <p className="text-body text-text-secondary">
            完整技術規範見{' '}
            <a
              href="https://support.ai-public.win/privacy.html"
              className="text-accent-primary underline underline-offset-4"
            >
              support-hub 客服與隱私告知
            </a>
            。
          </p>
        </section>
      </article>
    </main>
  );
}
