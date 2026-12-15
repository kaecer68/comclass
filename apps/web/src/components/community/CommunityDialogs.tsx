import { useEffect, useState } from 'react';
import type { CommunityContact } from '@comclass/contracts';
import { COMMUNITY_ATTACHMENT_LIMITS } from '@comclass/contracts';
import { Modal } from '../ui/Modal.js';
import { AppButton } from '../ui/AppButton.js';
import { RoleBadge } from '../ui/Chip.js';
import { PalettePicker } from '../ui/PalettePicker.js';
import type { PaletteKey } from '../../lib/palette.js';

const MAX_MEMBERS = 100;

/** 群組名稱上限（契約 CreateCommunityGroupSchema） */
const GROUP_NAME_MAX = 80;

/** 便利貼文字上限（契約 COMMUNITY_ATTACHMENT_LIMITS.stickyNoteMaxLength） */
const STICKY_MAX = COMMUNITY_ATTACHMENT_LIMITS.stickyNoteMaxLength;

/** 公告內容上限（契約 maxContentLength） */
const CONTENT_MAX = COMMUNITY_ATTACHMENT_LIMITS.maxContentLength;

/**
 * 設定個人便利貼標籤（只有自己看得到）。
 */
export function GroupTagDialog({
  open,
  groupName,
  initialText,
  initialColor,
  onSave,
  onClear,
  onClose,
}: {
  open: boolean;
  groupName: string;
  initialText: string | null;
  initialColor: PaletteKey | null;
  onSave: (text: string, color: PaletteKey) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const [text, setText] = useState(initialText ?? '');
  const [color, setColor] = useState<PaletteKey>(initialColor ?? 'emerald');

  useEffect(() => {
    if (!open) return;
    setText(initialText ?? '');
    setColor(initialColor ?? 'emerald');
  }, [open, initialText, initialColor]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="設定個人便利貼標籤"
      description="只有您自己看得到這張彩色便利貼。"
      footer={
        <>
          <AppButton variant="primary" onClick={() => onSave(text.trim(), color)}>
            儲存標籤
          </AppButton>
          <AppButton variant="secondary" onClick={onClear}>
            清除標籤
          </AppButton>
          <AppButton variant="ghost" onClick={onClose}>
            取消
          </AppButton>
        </>
      }
    >
      <div className="grid gap-3">
        <p className="text-body text-text-secondary">{groupName}</p>
        <label className="grid gap-1 text-body font-semibold" htmlFor="community-sticky-text">
          標籤文字
          <input
            id="community-sticky-text"
            value={text}
            maxLength={STICKY_MAX}
            onChange={(event) => setText(event.target.value)}
            className="min-h-12 rounded-control border border-border-control bg-surface-canvas px-3 text-title text-text-primary"
          />
        </label>
        <p className="text-meta text-text-secondary">
          上限 {STICKY_MAX} 字，目前 {text.length} 字；留白表示移除標籤。
        </p>
        <PalettePicker value={color} onChange={setColor} label="便利貼顏色" />
      </div>
    </Modal>
  );
}

/**
 * 通訊錄選員建群（教師專屬）。
 *
 * - 只顯示姓名與角色徽章：沒有 email、電話或課程標籤。
 */
export function ContactPickerDialog({
  open,
  contacts,
  onCreate,
  onClose,
}: {
  open: boolean;
  contacts: CommunityContact[];
  onCreate: (input: { name?: string; autoCloseAt: string | null; memberIds: string[] }) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [search, setSearch] = useState('');
  const [closeMode, setCloseMode] = useState<'7d' | '2w' | 'never' | 'custom'>('7d');
  const [customDate, setCustomDate] = useState('');
  const [selected, setSelected] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    setName('');
    setSearch('');
    setCloseMode('7d');
    setCustomDate('');
    setSelected([]);
  }, [open]);

  const term = search.trim().toLowerCase();
  const visible = contacts.filter((contact) =>
    term ? contact.displayName.toLowerCase().includes(term) : true,
  );

  function toggle(id: string) {
    setSelected((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : current.length >= MAX_MEMBERS
          ? current
          : [...current, id],
    );
  }

  function autoCloseAt(): string | null {
    if (closeMode === 'never') return null;
    if (closeMode === 'custom') {
      if (!customDate) return null;
      return new Date(`${customDate}T23:59:00`).toISOString();
    }
    const days = closeMode === '7d' ? 7 : 14;
    return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="通訊錄選員建立專屬群組"
      description="選擇成員後建立一個只給這些人的交流群組。"
      footer={
        <>
          <AppButton
            variant="primary"
            disabled={selected.length === 0}
            onClick={() =>
              onCreate({ name: name.trim() || undefined, autoCloseAt: autoCloseAt(), memberIds: selected })
            }
          >
            建立專屬群組
          </AppButton>
          <AppButton variant="ghost" onClick={onClose}>
            取消
          </AppButton>
        </>
      }
    >
      <div className="grid gap-3">
        <label className="grid gap-1 text-body font-semibold" htmlFor="community-group-name">
          群組名稱（選填）
          <input
            id="community-group-name"
            value={name}
            maxLength={GROUP_NAME_MAX}
            onChange={(event) => setName(event.target.value)}
            className="min-h-12 rounded-control border border-border-control bg-surface-canvas px-3 text-title text-text-primary"
          />
        </label>

        <fieldset className="grid gap-2">
          <legend className="text-body font-semibold">自動關閉時間</legend>
          <div className="flex flex-wrap gap-2">
            {[
              { key: '7d', label: '7 天後' },
              { key: '2w', label: '兩週後' },
              { key: 'never', label: '永不關閉' },
              { key: 'custom', label: '自訂日期' },
            ].map((option) => (
              <label
                key={option.key}
                className="inline-flex min-h-12 cursor-pointer items-center gap-2 rounded-control border border-border-control px-4 text-body font-semibold text-text-primary"
              >
                <input
                  type="radio"
                  name="community-auto-close"
                  value={option.key}
                  checked={closeMode === option.key}
                  onChange={() => setCloseMode(option.key as typeof closeMode)}
                />
                {option.label}
              </label>
            ))}
          </div>
          {closeMode === 'custom' ? (
            <label className="grid gap-1 text-body font-semibold" htmlFor="community-close-date">
              關閉日期
              <input
                id="community-close-date"
                type="date"
                value={customDate}
                onChange={(event) => setCustomDate(event.target.value)}
                className="min-h-12 rounded-control border border-border-control bg-surface-canvas px-3 text-title text-text-primary"
              />
            </label>
          ) : null}
        </fieldset>

        <label className="grid gap-1 text-body font-semibold" htmlFor="community-contact-search">
          搜尋成員
          <input
            id="community-contact-search"
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="min-h-12 rounded-control border border-border-control bg-surface-canvas px-3 text-title text-text-primary"
          />
        </label>

        <p className="text-meta text-text-secondary">
          已選 {selected.length} 人（上限 {MAX_MEMBERS} 人）；通訊錄只顯示姓名與角色。
        </p>

        <ul className="grid gap-1">
          {visible.map((contact) => (
            <li key={contact.id}>
              <label className="flex min-h-12 cursor-pointer items-center gap-2 rounded-control border border-border-subtle px-3">
                <input
                  type="checkbox"
                  checked={selected.includes(contact.id)}
                  onChange={() => toggle(contact.id)}
                />
                <span className="min-w-0 flex-1 truncate text-body text-text-primary">
                  {contact.displayName}
                </span>
                <RoleBadge
                  role={contact.role}
                  label={contact.role === 'teacher' ? '教師' : contact.role === 'student' ? '學生' : '學校行政'}
                />
              </label>
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}

/**
 * 發布置頂公告（教師專屬）：契約只有內容欄位，沒有標題。
 */
export function PublishAnnouncementDialog({
  open,
  onSubmit,
  onClose,
}: {
  open: boolean;
  onSubmit: (content: string) => void;
  onClose: () => void;
}) {
  const [content, setContent] = useState('');
  useEffect(() => {
    if (open) setContent('');
  }, [open]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="發布置頂公告"
      description="公告會置頂在對話上方，成員會收到通知。"
      footer={
        <>
          <AppButton
            variant="primary"
            disabled={content.trim().length === 0}
            onClick={() => onSubmit(content.trim())}
          >
            發布並置頂
          </AppButton>
          <AppButton variant="ghost" onClick={onClose}>
            取消
          </AppButton>
        </>
      }
    >
      <label className="grid gap-1 text-body font-semibold" htmlFor="community-announcement-content">
        公告內容
        <textarea
          id="community-announcement-content"
          rows={5}
          value={content}
          maxLength={CONTENT_MAX}
          onChange={(event) => setContent(event.target.value)}
          className="min-h-12 w-full rounded-control border border-border-control bg-surface-canvas p-3 text-title text-text-primary"
        />
      </label>
      <p className="mt-1 text-meta text-text-secondary">
        上限 {CONTENT_MAX} 字，目前 {content.length} 字。
      </p>
    </Modal>
  );
}

/**
 * 群組立即開課（教師專屬）：固定線上教室、免教案快開。
 */
export function StartGroupClassDialog({
  open,
  groupName,
  onConfirm,
  onClose,
}: {
  open: boolean;
  groupName: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="群組立即開課"
      description={`以線上教室開課，免教案 3 秒快開並附共用電子白板（${groupName}）。`}
      footer={
        <>
          <AppButton variant="primary" role="teacher" onClick={onConfirm}>
            立即開課並通知成員
          </AppButton>
          <AppButton variant="ghost" onClick={onClose}>
            取消
          </AppButton>
        </>
      }
    >
      <p className="text-body text-text-secondary">
        開課後會直接進入授課畫面，群組成員可在課堂中看到這則開課通知。
      </p>
    </Modal>
  );
}

/**
 * 延長／設定關閉時間（教師專屬）。
 */
export function EditCloseTimeDialog({
  open,
  currentAutoCloseAt,
  onSubmit,
  onClose,
}: {
  open: boolean;
  currentAutoCloseAt: string | null;
  onSubmit: (autoCloseAt: string | null) => void;
  onClose: () => void;
}) {
  const [date, setDate] = useState('');

  useEffect(() => {
    if (!open) return;
    setDate(currentAutoCloseAt ? currentAutoCloseAt.slice(0, 10) : '');
  }, [open, currentAutoCloseAt]);

  function endOfMonth(): string {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 0).toISOString();
  }

  function fromNow(days: number): string {
    return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="延長／設定關閉時間"
      description="群組到期後會轉為唯讀存檔，之後仍可延長。"
      footer={
        <>
          <AppButton
            variant="primary"
            onClick={() =>
              onSubmit(date ? new Date(`${date}T23:59:00`).toISOString() : null)
            }
          >
            確認更新
          </AppButton>
          <AppButton variant="ghost" onClick={onClose}>
            取消
          </AppButton>
        </>
      }
    >
      <div className="grid gap-3">
        <div className="flex flex-wrap gap-2">
          <AppButton variant="outline" onClick={() => onSubmit(fromNow(7))}>
            ＋7 天
          </AppButton>
          <AppButton variant="outline" onClick={() => onSubmit(endOfMonth())}>
            延長至月底
          </AppButton>
          <AppButton variant="outline" onClick={() => onSubmit(null)}>
            改為永不關閉
          </AppButton>
        </div>
        <label className="grid gap-1 text-body font-semibold" htmlFor="community-close-date-input">
          關閉日期（留空＝永不關閉）
          <input
            id="community-close-date-input"
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
            className="min-h-12 rounded-control border border-border-control bg-surface-canvas px-3 text-title text-text-primary"
          />
        </label>
      </div>
    </Modal>
  );
}

/**
 * 發起同班小組討論（學生專屬；需 student_group_start 開啟）。
 */
export function StudentCreateTeamDialog({
  open,
  courses,
  selectedCourseId,
  classmates,
  onSelectCourse,
  onSubmit,
  onClose,
}: {
  open: boolean;
  courses: { id: string; name: string }[];
  selectedCourseId: string | null;
  classmates: CommunityContact[];
  onSelectCourse: (courseId: string) => void;
  onSubmit: (input: { name: string; autoCloseAt: string | null; memberIds: string[] }) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [closeMode, setCloseMode] = useState<'7d' | 'never'>('7d');
  const [selected, setSelected] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    setName('');
    setCloseMode('7d');
    setSelected([]);
  }, [open]);

  function toggle(id: string) {
    setSelected((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="發起同班小組討論"
      description="僅能邀請同班同學；任課教師可檢視與協助維護秩序。"
      footer={
        <>
          <AppButton
            variant="primary"
            role="student"
            disabled={name.trim().length === 0 || selected.length === 0}
            onClick={() =>
              onSubmit({
                name: name.trim(),
                autoCloseAt:
                  closeMode === 'never'
                    ? null
                    : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
                memberIds: selected,
              })
            }
          >
            建立小組討論群
          </AppButton>
          <AppButton variant="ghost" onClick={onClose}>
            取消
          </AppButton>
        </>
      }
    >
      <div className="grid gap-3">
        <label className="grid gap-1 text-body font-semibold" htmlFor="community-team-course">
          同班
          <select
            id="community-team-course"
            value={selectedCourseId ?? ''}
            onChange={(event) => onSelectCourse(event.target.value)}
            className="min-h-12 rounded-control border border-border-control bg-surface-canvas px-3 text-title text-text-primary"
          >
            <option value="">請選擇班級</option>
            {courses.map((course) => (
              <option key={course.id} value={course.id}>
                {course.name}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-body font-semibold" htmlFor="community-team-name">
          群組名稱
          <input
            id="community-team-name"
            value={name}
            maxLength={GROUP_NAME_MAX}
            onChange={(event) => setName(event.target.value)}
            className="min-h-12 rounded-control border border-border-control bg-surface-canvas px-3 text-title text-text-primary"
          />
        </label>
        <fieldset className="grid gap-2">
          <legend className="text-body font-semibold">自動關閉時間</legend>
          <div className="flex flex-wrap gap-2">
            {[
              { key: '7d', label: '7 天後' },
              { key: 'never', label: '永不關閉' },
            ].map((option) => (
              <label
                key={option.key}
                className="inline-flex min-h-12 cursor-pointer items-center gap-2 rounded-control border border-border-control px-4 text-body font-semibold text-text-primary"
              >
                <input
                  type="radio"
                  name="community-team-close"
                  checked={closeMode === option.key}
                  onChange={() => setCloseMode(option.key as typeof closeMode)}
                />
                {option.label}
              </label>
            ))}
          </div>
        </fieldset>
        <p className="text-meta text-text-secondary">
          已選 {selected.length} 位同學；請先選擇班級再挑選同學。
        </p>
        <ul className="grid gap-1">
          {classmates.map((mate) => (
            <li key={mate.id}>
              <label className="flex min-h-12 cursor-pointer items-center gap-2 rounded-control border border-border-subtle px-3">
                <input
                  type="checkbox"
                  checked={selected.includes(mate.id)}
                  onChange={() => toggle(mate.id)}
                />
                <span className="min-w-0 flex-1 truncate text-body text-text-primary">
                  {mate.displayName}
                </span>
              </label>
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}

/**
 * 編輯已發出的訊息。
 */
export function EditMessageDialog({
  open,
  initialContent,
  onSubmit,
  onClose,
}: {
  open: boolean;
  initialContent: string;
  onSubmit: (content: string) => void;
  onClose: () => void;
}) {
  const [content, setContent] = useState(initialContent);
  useEffect(() => {
    if (open) setContent(initialContent);
  }, [open, initialContent]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="編輯訊息"
      description="修改後訊息旁將標示已編輯，系統保留編輯前稽核紀錄。"
      footer={
        <>
          <AppButton
            variant="primary"
            disabled={content.trim().length === 0}
            onClick={() => onSubmit(content.trim())}
          >
            儲存修改
          </AppButton>
          <AppButton variant="ghost" onClick={onClose}>
            取消
          </AppButton>
        </>
      }
    >
      <label className="grid gap-1 text-body font-semibold" htmlFor="community-edit-content">
        訊息內容
        <textarea
          id="community-edit-content"
          rows={4}
          value={content}
          maxLength={CONTENT_MAX}
          onChange={(event) => setContent(event.target.value)}
          className="min-h-12 w-full rounded-control border border-border-control bg-surface-canvas p-3 text-title text-text-primary"
        />
      </label>
    </Modal>
  );
}

/**
 * 二次確認（撤回／移除）。
 */
export function ConfirmMessageActionDialog({
  open,
  title,
  description,
  confirmLabel,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      footer={
        <>
          <AppButton variant="danger" onClick={onConfirm}>
            {confirmLabel}
          </AppButton>
          <AppButton variant="ghost" onClick={onClose}>
            取消
          </AppButton>
        </>
      }
    >
      <p className="text-body text-text-secondary">確認後會立即更新畫面。</p>
    </Modal>
  );
}
