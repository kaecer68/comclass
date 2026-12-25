import { useState } from 'react';
import { Button, GlassPanel, useToast } from '@comclass/ui';
import { HubShell } from '../../components/hub/HubShell.js';
import { Modal } from '../../components/ui/Modal.js';
import { hubApi } from '../../lib/hub-api-client.js';

const PARTNER_TYPES = [
  { value: 'county_node', label: '縣市教網中心／學校節點' },
  { value: 'plc_showcase', label: '輔導團／共備社群專區' },
  { value: 'creator_fellow', label: '創始共創老師' },
];

function HubAlliancePageContent() {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [partnerType, setPartnerType] = useState('county_node');
  const [orgName, setOrgName] = useState('');
  const [countyCode, setCountyCode] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [subjectFocus, setSubjectFocus] = useState('');
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  async function submit() {
    if (busy || !orgName.trim() || !contactName.trim() || !contactEmail.trim()) return;
    setBusy(true);
    try {
      await hubApi.submitPartnerApplication({
        partnerType: partnerType as 'county_node',
        orgName: orgName.trim(),
        countyCode: countyCode.trim() || null,
        contactName: contactName.trim(),
        contactEmail: contactEmail.trim(),
        subjectFocus: subjectFocus.trim(),
      });
      setSubmitted(true);
      setOpen(false);
      toast.show({ title: '已收到共創聯盟申請', description: '我們會盡快與你聯繫。', variant: 'success' });
    } catch (cause) {
      toast.show({ title: '申請送出失敗', description: cause instanceof Error ? cause.message : '請稍後再試', variant: 'error' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="grid gap-6">
        <section className="grid gap-3 rounded-3xl border border-border-subtle bg-surface-panel p-6">
          <h1 className="text-3xl font-bold text-text-primary">加入共創聯盟</h1>
          <p className="max-w-3xl text-body text-text-secondary">
            一起把免費教學資源留在自家機房，接上全國活教案池，也讓第一線老師的共備成果被看見。
          </p>
          <div>
            <Button variant="primary" className="min-h-12" onClick={() => setOpen(true)}>
              填寫共創聯盟申請
            </Button>
          </div>
          {submitted ? (
            <p role="status" className="rounded-xl bg-accent-lock-soft p-3 font-semibold text-text-primary">
              申請已送出，我們會盡快與你聯繫。
            </p>
          ) : null}
        </section>

        <section className="grid gap-4 lg:grid-cols-2">
          <GlassPanel className="rounded-2xl p-5">
            <h2 className="text-2xl font-bold">縣市教網中心・學校・輔導團</h2>
            <ul className="mt-3 grid list-disc gap-2 pl-5 text-body text-text-secondary">
              <li>資料 100% 留在學校自己的主機，不必把校內資料交給外部平台。</li>
              <li>直接連到全國免費教案，開箱就有可用的免費教學資源。</li>
              <li>免費縣市／輔導團冠名專區與認證徽章。</li>
              <li>跨縣市採用數與公立推廣年度成果報表，方便年度成果整理。</li>
            </ul>
          </GlassPanel>
          <GlassPanel className="rounded-2xl p-5">
            <h2 className="text-2xl font-bold">第一線老師・共備社群</h2>
            <ul className="mt-3 grid list-disc gap-2 pl-5 text-body text-text-secondary">
              <li>公開分享通過檢核與課堂活動可獲得 AI 備課額度。</li>
              <li>快速產生《108 課綱共備與公開授課佐證表》。</li>
              <li>創始共創夥伴可優先參與公益教案合作與原創深度課程。</li>
              <li>非商業授權教案與外部免費教學資源永遠免費開放。</li>
            </ul>
          </GlassPanel>
        </section>

        <section
          aria-labelledby="alliance-tech-heading"
          className="rounded-2xl border border-border-subtle bg-surface-panel p-5"
        >
          <h2 id="alliance-tech-heading" className="text-xl font-bold">
            給教網中心與資訊組長：技術與授權細節
          </h2>
          <dl className="mt-3 grid gap-3 text-body text-text-secondary md:grid-cols-2">
            <div>
              <dt className="font-bold text-text-primary">開源授權</dt>
              <dd>核心採 AGPL-3.0-only 開源，可檢視原始碼、無廠商鎖定。</dd>
            </div>
            <div>
              <dt className="font-bold text-text-primary">單一登入（OIDC）</dt>
              <dd>支援標準 OIDC，可串接 Google、Microsoft 與校務單一登入。</dd>
            </div>
            <div>
              <dt className="font-bold text-text-primary">校園網路（TURN/TLS）</dt>
              <dd>內建 TURN/TLS 防火牆穿透與弱網保底語音，跨校連線不必改動校園防火牆政策。</dd>
            </div>
            <div>
              <dt className="font-bold text-text-primary">教案改編（Fork）</dt>
              <dd>Learn Hub 教案可合法改編（Fork），保留原作者與授權標示，並累積跨校採用紀錄。</dd>
            </div>
          </dl>
        </section>

        <section className="rounded-2xl border border-border-subtle bg-surface-panel p-5">
          <h2 className="text-xl font-bold">公益開放承諾</h2>
          <p className="mt-2 text-body text-text-secondary">
            只供教學、不收費的教案與外部免費資源永遠免費開放；只有作者另行授權的原創課程才可能收費，不影響免費資源的公開使用。
          </p>
        </section>
      </div>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="共創聯盟申請"
        description="填寫聯絡資訊後，我們會依申請角色與你討論下一步。"
      >
        <div className="grid gap-3">
          <label className="grid gap-1 text-sm font-semibold">
            申請角色
            <select
              className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
              value={partnerType}
              onChange={(event) => setPartnerType(event.target.value)}
            >
              {PARTNER_TYPES.map((item) => (
                <option key={item.value} value={item.value}>{item.label}</option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            學校／單位／社群名稱
            <input
              className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
              value={orgName}
              onChange={(event) => setOrgName(event.target.value)}
              placeholder="例如 臺北市教育網路中心"
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-sm font-semibold">
              縣市代碼（選填）
              <input
                className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                value={countyCode}
                onChange={(event) => setCountyCode(event.target.value)}
                placeholder="例如 TPE"
              />
            </label>
            <label className="grid gap-1 text-sm font-semibold">
              主要關注科目
              <input
                className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                value={subjectFocus}
                onChange={(event) => setSubjectFocus(event.target.value)}
                placeholder="例如 自然科學"
              />
            </label>
          </div>
          <label className="grid gap-1 text-sm font-semibold">
            聯絡人姓名
            <input
              className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
              value={contactName}
              onChange={(event) => setContactName(event.target.value)}
            />
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            聯絡電子郵件
            <input
              type="email"
              className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
              value={contactEmail}
              onChange={(event) => setContactEmail(event.target.value)}
            />
          </label>
          <Button
            variant="primary"
            className="min-h-12"
            disabled={busy || !orgName.trim() || !contactName.trim() || !contactEmail.trim()}
            onClick={() => void submit()}
          >
            送出申請
          </Button>
        </div>
      </Modal>
    </>
  );
}
export function HubAlliancePage() {
  return (
    <HubShell>
      <HubAlliancePageContent />
    </HubShell>
  );
}
