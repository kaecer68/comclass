# 生成 M5-C 舊教案回歸樣本（10 份跨學科；含 15 頁 PPT 計時樣本）
from pathlib import Path
from pptx import Presentation
from pptx.util import Inches, Pt
from docx import Document
from docx.shared import Pt as DocPt
from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.cidfonts import UnicodeCIDFont
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer

out = Path(__file__).resolve().parent.parent / 'docs' / 'seed' / 'import-samples'
out.mkdir(parents=True, exist_ok=True)

def add_slide(prs, title, bullets):
    layout = prs.slide_layouts[1]
    slide = prs.slides.add_slide(layout)
    slide.shapes.title.text = title
    body = slide.placeholders[1].text_frame
    body.text = bullets[0]
    for line in bullets[1:]:
        p = body.add_paragraph()
        p.text = line
        p.font.size = Pt(20)

def make_pptx(name, deck_title, slides):
    prs = Presentation()
    for title, bullets in slides:
        add_slide(prs, title, bullets)
    prs.save(str(out / name))

def make_docx(name, title, sections):
    doc = Document()
    h = doc.add_heading(title, level=1)
    for heading, body in sections:
        doc.add_heading(heading, level=2)
        p = doc.add_paragraph(body)
        p.style.font.size = DocPt(12)
    doc.save(str(out / name))

pdfmetrics.registerFont(UnicodeCIDFont('STSong-Light'))

def make_pdf(name, title, sections):
    path = str(out / name)
    styles = getSampleStyleSheet()
    h1 = ParagraphStyle('h1z', parent=styles['Heading1'], fontName='STSong-Light')
    body = ParagraphStyle('bz', parent=styles['BodyText'], fontName='STSong-Light', fontSize=11)
    story = [Paragraph(title, h1), Spacer(1, 12)]
    for heading, text in sections:
        story.append(Paragraph(heading, h1))
        story.append(Paragraph(text, body))
        story.append(Spacer(1, 8))
    SimpleDocTemplate(path, pagesize=A4).build(story)

water = [
    ('水循環的起點', ['太陽加熱地表水，水蒸發成水氣', '水氣上升遇冷凝結成雲滴', '凝結是水循環的關鍵過程']),
    ('降水與逕流', ['雲滴增大後以雨或雪降回地表', '部分水沿地表逕流匯入河川', '部分水入滲成為地下水']),
    ('蒸發與蒸散', ['植物葉片的水分以蒸散回到大氣', '蒸散與蒸發合稱蒸發散', '森林是重要的蒸散來源']),
    ('水庫與人類用水', ['水庫調節河川流量', '家庭用水與農業灌溉依賴水庫', '節約用水從日常生活開始']),
    ('地下水補注', ['雨水入滲補注地下水', '過度抽水造成地層下陷', '補注區的保護同樣重要']),
    ('水循環與氣候', ['氣溫上升提高蒸發速率', '極端降雨與乾旱交替出現', '水循環變動影響糧食安全']),
    ('課堂活動', ['畫出水循環流程圖並標示能量來源', '小組討論都市水土保持的做法', '回家記錄一日用水量']),
    ('重點回顧', ['水循環由蒸發、凝結、降水、逕流組成', '太陽與重力是主要驅動力', '人類活動改變水的分布與品質']),
]
make_pptx('01-自然-水循環.pptx', '水循環', water)

equation = [
    ('一元一次方程式的意義', ['方程式是含未知數的等式', '一元一次表示未知數只有一個且次方為一', '解是使等式成立的未知數值']),
    ('等量公理', ['等式兩邊同加同減不影響解', '等式兩邊同乘同除非除數為零', '運用等量公理化簡方程式']),
    ('移項法則', ['移項就是把項移到另一邊並變號', '未知數項歸一邊、常數項歸一邊', '化簡後得到 ax = b 的形式']),
    ('解題步驟', ['去分母、去括號', '移項與合併同類項', '兩邊同除以係數並驗算']),
    ('應用問題', ['設未知數並列方程式', '依題意建立等量關係', '解得結果後回到情境檢查合理性']),
    ('重點回顧', ['解方程式靠等量公理與移項', '驗算可發現計算錯誤', '應用題先列式再求解']),
]
make_pptx('02-數學-一元一次方程式.pptx', '一元一次方程式', equation)

make_docx('03-社會-臺灣水資源.docx', '臺灣的水資源與利用', [
    ('水資源分布', '臺灣年雨量豐沛，但降雨時間與空間分布不均，南部乾季明顯。'),
    ('用水結構', '農業用水占比最高，其次為工業與民生用水；水庫與攔河堰是主要供水設施。'),
    ('永續利用', '面對氣候變遷，需推動節水、再生水與水庫清淤，並保護集水區。'),
])

make_docx('04-語文-記敘文寫作.docx', '記敘文的取材與結構', [
    ('取材', '從生活中選擇印象深刻的事件，聚焦一個主題，不急著說教。'),
    ('結構', '開頭點題、中間依時間或空間安排事件、結尾回應感受與體會。'),
    ('細節描寫', '用動作、對話與感官描寫代替抽象形容，讓讀者看見畫面。'),
])

art = [
    ('視覺元素', ['線條、形狀、色彩、質感與空間', '視覺元素是構圖的基本材料', '不同元素組合產生不同感受']),
    ('色彩語言', ['色相、明度與彩度', '冷暖色影響情緒', '對比色讓主題突出']),
    ('構圖原則', ['三分法安排視覺重點', '對稱與不對稱取得平衡', '留白讓畫面呼吸']),
    ('創作練習', ['以校園為題蒐集色彩靈感', '用幾何形狀完成一張構成練習', '同學互評並說明理由']),
    ('重點回顧', ['看懂元素才能讀懂作品', '色彩與構圖服務主題', '練習從觀察開始']),
]
make_pptx('05-藝術-視覺元素.pptx', '視覺元素與構圖', art)

make_pdf('06-健體-均衡飲食.pdf', '均衡飲食與健康', [
    ('六大類食物', '全穀雜糧、豆魚蛋肉、乳品、蔬菜、水果與油脂堅果，各有建議份量。'),
    ('均衡原則', '每餐有蔬菜、有蛋白質、有主食，少糖少油少鹽，並補足水分。'),
    ('行動建議', '記錄一週飲食，檢視份量與種類，逐步調整而非一次全改。'),
])

make_pdf('07-綜合-校園安全.pdf', '校園安全與風險辨識', [
    ('常見風險', '走廊奔跑、樓梯推擠、運動傷害與電器使用不當。'),
    ('預防做法', '建立動線規則、張貼警示、定期檢查設備與落實值日制度。'),
    ('緊急應變', '熟記疏散路線與集合點，遇到事故先通報再依指示處理。'),
])

tech = [
    ('資訊倫理', ['尊重智慧財產權與授權條款', '不散布未經查證的訊息', '保護自己與他人的隱私']),
    ('帳號安全', ['密碼不共用、定期更換', '啟用兩步驟驗證', '不在可疑網站輸入帳密']),
    ('數位足跡', ['發文前思考公開範圍', '截圖轉傳也可能侵權', '網路行為留下長期紀錄']),
    ('課堂討論', ['小組分析一則網路爭議案例', '提出可行的自律公約', '分享如何辨識假訊息']),
]
make_pptx('08-科技-資訊倫理.pptx', '資訊倫理與安全', tech)

long_slides = []
topics = ['水循環', '岩石與礦物', '天氣與氣候', '聲音的傳播', '光的反射']
for chapter, topic in enumerate(topics):
    long_slides.append((f'{topic}（一）', [f'{topic}的基本概念', '生活中的例子', '課堂提問與討論']))
    long_slides.append((f'{topic}（二）', ['實驗或觀察活動', '記錄與分析', '小組分享']))
    long_slides.append((f'{topic}（三）', ['重點整理', '練習題', '作業說明']))
make_pptx('09-自然-15頁綜合複習.pptx', '自然科綜合複習', long_slides)

make_pdf('10-社會-城鄉差異.pdf', '城鄉差異與生活', [
    ('人口與產業', '都市以服務業與工商業為主，鄉村以農業與觀光為主，人口密度差異明顯。'),
    ('生活機能', '交通、醫療與教育資源分布不均，影響居民日常選擇。'),
    ('區域發展', '透過交通建設與產業輔導縮短差距，同時保留地方特色。'),
])

print('generated', len(list(out.iterdir())), 'files in', out)
