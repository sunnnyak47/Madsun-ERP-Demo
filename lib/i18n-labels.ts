/**
 * Screen ke naam (button, khaana, heading, column): "English|हिन्दी|ਪੰਜਾਬੀ".
 * Yeh poora naam milne par hi badalte hain, kisi lambe vaakya ya data ke andar nahi.
 */
const LABELS = `
Pending Actions — Owner Control Tower|अटके हुए काम — मालिक के लिए|ਅਟਕੇ ਹੋਏ ਕੰਮ — ਮਾਲਕ ਲਈ
Pending item|बाकी काम|ਬਾਕੀ ਕੰਮ
₹ Value|₹ रकम|₹ ਰਕਮ
Pending since|कब से बाकी|ਕਦੋਂ ਤੋਂ ਬਾਕੀ
days|दिन|ਦਿਨ
View payments|पेमेंट देखें|ਪੇਮੈਂਟ ਦੇਖੋ
View order book|ऑर्डर बुक देखें|ਆਰਡਰ ਬੁੱਕ ਦੇਖੋ
Export e-way data|ई-वे डेटा निकालें|ਈ-ਵੇ ਡਾਟਾ ਕੱਢੋ
Send reminder|याद दिलाएँ|ਯਾਦ ਕਰਾਓ
See machine|मशीन देखें|ਮਸ਼ੀਨ ਦੇਖੋ
See die|डाई देखें|ਡਾਈ ਦੇਖੋ
View service|सर्विस देखें|ਸਰਵਿਸ ਦੇਖੋ
View quality|क्वालिटी देखें|ਕੁਆਲਿਟੀ ਦੇਖੋ
Do QC|QC करें|QC ਕਰੋ
Approve drafts|कच्ची एंट्री मंज़ूर करें|ਕੱਚੀ ਐਂਟਰੀ ਮਨਜ਼ੂਰ ਕਰੋ
View rates|रेट देखें|ਰੇਟ ਦੇਖੋ
Burning report|बर्निंग रिपोर्ट|ਬਰਨਿੰਗ ਰਿਪੋਰਟ
View dead stock|डेड स्टॉक देखें|ਡੈੱਡ ਸਟਾਕ ਦੇਖੋ
Daily Owner Summary — 6 PM Report|मालिक के लिए दिन का सारांश — शाम 6 बजे|ਮਾਲਕ ਲਈ ਦਿਨ ਦਾ ਸਾਰ — ਸ਼ਾਮ 6 ਵਜੇ
Copy Summary|सारांश कॉपी करें|ਸਾਰ ਕਾਪੀ ਕਰੋ
Send on WhatsApp|WhatsApp पर भेजें|WhatsApp 'ਤੇ ਭੇਜੋ
Total Items|कुल आइटम|ਕੁੱਲ ਆਈਟਮ
Stock value|स्टॉक की कीमत|ਸਟਾਕ ਦੀ ਕੀਮਤ
Stock Value|स्टॉक की कीमत|ਸਟਾਕ ਦੀ ਕੀਮਤ
Open item list →|आइटम की लिस्ट खोलें →|ਆਈਟਮ ਦੀ ਲਿਸਟ ਖੋਲ੍ਹੋ →
Low Stock Items|कम स्टॉक वाले आइटम|ਘੱਟ ਸਟਾਕ ਵਾਲੇ ਆਈਟਮ
At / below reorder level|मँगाने की सीमा पर या नीचे|ਮੰਗਵਾਉਣ ਦੀ ਹੱਦ 'ਤੇ ਜਾਂ ਹੇਠਾਂ
View low stock, create PR →|कम स्टॉक देखें, माँग बनाएँ →|ਘੱਟ ਸਟਾਕ ਦੇਖੋ, ਮੰਗ ਬਣਾਓ →
Open Purchase Orders|खुले परचेज़ ऑर्डर|ਖੁੱਲ੍ਹੇ ਪਰਚੇਜ਼ ਆਰਡਰ
overdue delivery|लेट डिलीवरी|ਲੇਟ ਡਿਲੀਵਰੀ
View open POs, add gate entry →|खुले PO देखें, गेट एंट्री करें →|ਖੁੱਲ੍ਹੇ PO ਦੇਖੋ, ਗੇਟ ਐਂਟਰੀ ਕਰੋ →
PRs Waiting Approval|मंज़ूरी के लिए रुकी माँग|ਮਨਜ਼ੂਰੀ ਲਈ ਰੁਕੀ ਮੰਗ
auto-PR from reorder level|कम स्टॉक से खुद बनी माँग|ਘੱਟ ਸਟਾਕ ਤੋਂ ਆਪ ਬਣੀ ਮੰਗ
Approve / Reject →|मंज़ूर / मना करें →|ਮਨਜ਼ੂਰ / ਮਨ੍ਹਾ ਕਰੋ →
Machines In Finished Stock|तैयार मशीनें|ਤਿਆਰ ਮਸ਼ੀਨਾਂ
Machines In Stock|स्टॉक में मशीनें|ਸਟਾਕ ਵਿੱਚ ਮਸ਼ੀਨਾਂ
Serial list|सीरियल लिस्ट|ਸੀਰੀਅਲ ਲਿਸਟ
Open serial list →|सीरियल लिस्ट खोलें →|ਸੀਰੀਅਲ ਲਿਸਟ ਖੋਲ੍ਹੋ →
View machines, dispatch →|मशीनें देखें, भेजें →|ਮਸ਼ੀਨਾਂ ਦੇਖੋ, ਭੇਜੋ →
Returnable Challans Pending|वापसी वाले चालान बाकी|ਵਾਪਸੀ ਵਾਲੇ ਚਲਾਨ ਬਾਕੀ
overdue · Job work|लेट · जॉब वर्क|ਲੇਟ · ਜੌਬ ਵਰਕ
View challans, receive material back →|चालान देखें, माल वापस लें →|ਚਲਾਨ ਦੇਖੋ, ਮਾਲ ਵਾਪਸ ਲਓ →
Dispatched, Not Invoiced|माल गया, बिल नहीं बना|ਮਾਲ ਗਿਆ, ਬਿੱਲ ਨਹੀਂ ਬਣਿਆ
Pending dispatch|भेजना बाकी|ਭੇਜਣਾ ਬਾਕੀ
View dispatches, mark invoiced →|डिस्पैच देखें, बिल बनाएँ →|ਡਿਸਪੈਚ ਦੇਖੋ, ਬਿੱਲ ਬਣਾਓ →
Assembly Jobs Open|खुले असेंबली जॉब|ਖੁੱਲ੍ਹੇ ਅਸੈਂਬਲੀ ਜੌਬ
Production|उत्पादन|ਉਤਪਾਦਨ
View jobs, add receipt / issue →|जॉब देखें, माल दें / लें →|ਜੌਬ ਦੇਖੋ, ਮਾਲ ਦਿਓ / ਲਓ →
Cash + Bank|नकद + बैंक|ਨਕਦ + ਬੈਂਕ
Cash|नकद|ਨਕਦ
· Bank|· बैंक|· ਬੈਂਕ
Open accounts →|हिसाब खोलें →|ਹਿਸਾਬ ਖੋਲ੍ਹੋ →
Receivable|लेना है|ਲੈਣਾ ਹੈ
Customer outstanding ageing|ग्राहकों से बाकी|ਗਾਹਕਾਂ ਤੋਂ ਬਾਕੀ
View outstanding →|बाकी देखें →|ਬਾਕੀ ਦੇਖੋ →
Payable|देना है|ਦੇਣਾ ਹੈ
Supplier payment due|सप्लायर को देना बाकी|ਸਪਲਾਇਰ ਨੂੰ ਦੇਣਾ ਬਾਕੀ
View payments due →|देने वाले पेमेंट देखें →|ਦੇਣ ਵਾਲੇ ਪੇਮੈਂਟ ਦੇਖੋ →
Draft Vouchers Awaiting Approval|मंज़ूरी के लिए रुकी कच्ची एंट्री|ਮਨਜ਼ੂਰੀ ਲਈ ਰੁਕੀ ਕੱਚੀ ਐਂਟਰੀ
— accounts will update only after approval|— मंज़ूरी के बाद ही हिसाब में जाएगी|— ਮਨਜ਼ੂਰੀ ਤੋਂ ਬਾਅਦ ਹੀ ਹਿਸਾਬ ਵਿੱਚ ਜਾਵੇਗੀ
Approve all drafts →|सब मंज़ूर करें →|ਸਭ ਮਨਜ਼ੂਰ ਕਰੋ →
Approve All Drafts|सभी कच्ची एंट्री मंज़ूर करें|ਸਾਰੀਆਂ ਕੱਚੀਆਂ ਐਂਟਰੀਆਂ ਮਨਜ਼ੂਰ ਕਰੋ
Order Book (Sales Orders)|ऑर्डर बुक (सेल्स ऑर्डर)|ਆਰਡਰ ਬੁੱਕ (ਸੇਲਜ਼ ਆਰਡਰ)
Pending value|बाकी रकम|ਬਾਕੀ ਰਕਮ
Pending Value|बाकी रकम|ਬਾਕੀ ਰਕਮ
delivery overdue|डिलीवरी लेट|ਡਿਲੀਵਰੀ ਲੇਟ
View order book →|ऑर्डर बुक देखें →|ਆਰਡਰ ਬੁੱਕ ਦੇਖੋ →
QC Pending (Gate → GRN)|QC बाकी (गेट → GRN)|QC ਬਾਕੀ (ਗੇਟ → GRN)
Material arrived, quality check pending|माल आया, जाँच बाकी|ਮਾਲ ਆਇਆ, ਜਾਂਚ ਬਾਕੀ
Run QC, create GRN →|QC करें, GRN बनाएँ →|QC ਕਰੋ, GRN ਬਣਾਓ →
Low stock — order soon|कम स्टॉक — जल्दी मँगाएँ|ਘੱਟ ਸਟਾਕ — ਜਲਦੀ ਮੰਗਵਾਓ
Reorder at|कब मँगाना है|ਕਦੋਂ ਮੰਗਵਾਉਣਾ ਹੈ
Reorder At|कब मँगाना है|ਕਦੋਂ ਮੰਗਵਾਉਣਾ ਹੈ
Pending deliveries|जो माल आना बाकी है|ਜੋ ਮਾਲ ਆਉਣਾ ਬਾਕੀ ਹੈ
Supplier / Items|सप्लायर / आइटम|ਸਪਲਾਇਰ / ਆਈਟਮ
Expected|कब आएगा|ਕਦੋਂ ਆਵੇਗਾ
Grade stock|ग्रेड स्टॉक|ਗ੍ਰੇਡ ਸਟਾਕ
Heat numbers|हीट नंबर|ਹੀਟ ਨੰਬਰ
Heat number|हीट नंबर|ਹੀਟ ਨੰਬਰ
Kg and pieces|किलो और पीस|ਕਿਲੋ ਅਤੇ ਪੀਸ
Rates, packing, grades|रेट, पैकिंग, ग्रेड|ਰੇਟ, ਪੈਕਿੰਗ, ਗ੍ਰੇਡ
Rates and packing|रेट और पैकिंग|ਰੇਟ ਅਤੇ ਪੈਕਿੰਗ
Bin|बिन|ਬਿਨ
Store Number|स्टोर नंबर|ਸਟੋਰ ਨੰਬਰ
Issue Type|देने का तरीका|ਦੇਣ ਦਾ ਤਰੀਕਾ
Raw Material|कच्चा माल|ਕੱਚਾ ਮਾਲ
Finished Good|तैयार माल|ਤਿਆਰ ਮਾਲ
Consumable|खपत का सामान|ਖਪਤ ਦਾ ਸਾਮਾਨ
Bought-Out|बाहर से खरीदा|ਬਾਹਰੋਂ ਖਰੀਦਿਆ
Create PR|माँग (PR) बनाएँ|ਮੰਗ (PR) ਬਣਾਓ
Deactivate|बंद करें|ਬੰਦ ਕਰੋ
Add new item|नया आइटम जोड़ें|ਨਵਾਂ ਆਈਟਮ ਜੋੜੋ
Add Item|आइटम जोड़ें|ਆਈਟਮ ਜੋੜੋ
Item Code|आइटम कोड|ਆਈਟਮ ਕੋਡ
Item Name|आइटम का नाम|ਆਈਟਮ ਦਾ ਨਾਂ
Rate (₹)|रेट (₹)|ਰੇਟ (₹)
Reorder Level|कितना बचने पर मँगाएँ|ਕਿੰਨਾ ਬਚਣ 'ਤੇ ਮੰਗਵਾਓ
Reorder Quantity|हर बार कितना मँगाएँ|ਹਰ ਵਾਰ ਕਿੰਨਾ ਮੰਗਵਾਓ
Minimum Order Qty|कम से कम ऑर्डर|ਘੱਟੋ-ਘੱਟ ਆਰਡਰ
Bin / Storage Location|बिन / रखने की जगह|ਬਿਨ / ਰੱਖਣ ਦੀ ਥਾਂ
Delivery Time (days)|कितने दिन में आता है|ਕਿੰਨੇ ਦਿਨ ਵਿੱਚ ਆਉਂਦਾ ਹੈ
Delivery Time|आने का समय|ਆਉਣ ਦਾ ਸਮਾਂ
Safety Stock|बचाव का स्टॉक|ਬਚਾਅ ਦਾ ਸਟਾਕ
Average Daily Use|रोज़ की औसत खपत|ਰੋਜ਼ ਦੀ ਔਸਤ ਖਪਤ
HSN Code (for e-way bill)|HSN कोड (ई-वे बिल के लिए)|HSN ਕੋਡ (ਈ-ਵੇ ਬਿੱਲ ਲਈ)
GST Rate %|GST रेट %|GST ਰੇਟ %
GST %|GST %|GST %
Weight per piece, kg (forging)|एक पीस का वज़न, किलो (फोर्जिंग)|ਇੱਕ ਪੀਸ ਦਾ ਵਜ਼ਨ, ਕਿਲੋ (ਫੋਰਜਿੰਗ)
Forging type|फोर्जिंग का प्रकार|ਫੋਰਜਿੰਗ ਦੀ ਕਿਸਮ
Alerts & Notifications|अलर्ट और सूचनाएँ|ਅਲਰਟ ਅਤੇ ਸੂਚਨਾਵਾਂ
My alerts|मेरे अलर्ट|ਮੇਰੇ ਅਲਰਟ
Mark all as read|सब पढ़ लिए|ਸਭ ਪੜ੍ਹ ਲਏ
Detail|जानकारी|ਜਾਣਕਾਰੀ
Details|जानकारी|ਜਾਣਕਾਰੀ
NEW|नया|ਨਵਾਂ
Read|पढ़ा|ਪੜ੍ਹਿਆ
Alert settings (Manager only)|अलर्ट की सेटिंग (सिर्फ मैनेजर)|ਅਲਰਟ ਦੀ ਸੈਟਿੰਗ (ਸਿਰਫ਼ ਮੈਨੇਜਰ)
Save settings|सेटिंग सेव करें|ਸੈਟਿੰਗ ਸੇਵ ਕਰੋ
Burning loss|बर्निंग लॉस|ਬਰਨਿੰਗ ਲੌਸ
Fuel and power|तेल और बिजली|ਤੇਲ ਅਤੇ ਬਿਜਲੀ
Items below reorder level (|मँगाने की सीमा से नीचे के आइटम (|ਮੰਗਵਾਉਣ ਦੀ ਹੱਦ ਤੋਂ ਹੇਠਾਂ ਦੇ ਆਈਟਮ (
Export Excel (.xlsx)|Excel में निकालें (.xlsx)|Excel ਵਿੱਚ ਕੱਢੋ (.xlsx)
Suggested Order|कितना मँगाएँ|ਕਿੰਨਾ ਮੰਗਵਾਓ
Pending purchase orders (|जो ऑर्डर आए नहीं (|ਜੋ ਆਰਡਰ ਆਏ ਨਹੀਂ (
Items (received / ordered)|आइटम (आया / मँगाया)|ਆਈਟਮ (ਆਇਆ / ਮੰਗਵਾਇਆ)
Pending Qty|बाकी मात्रा|ਬਾਕੀ ਮਾਤਰਾ
Current stock|अभी का स्टॉक|ਹੁਣ ਦਾ ਸਟਾਕ
Consumable usage by department|विभाग के हिसाब से खपत|ਵਿਭਾਗ ਦੇ ਹਿਸਾਬ ਨਾਲ ਖਪਤ
Department|विभाग|ਵਿਭਾਗ
Qty Issued|कितना दिया|ਕਿੰਨਾ ਦਿੱਤਾ
Monthly purchase & issue summary|हर महीने की खरीद और खपत|ਹਰ ਮਹੀਨੇ ਦੀ ਖਰੀਦ ਅਤੇ ਖਪਤ
Month|महीना|ਮਹੀਨਾ
Purchase Value (GRN)|खरीद की रकम (GRN)|ਖਰੀਦ ਦੀ ਰਕਮ (GRN)
Issue Value|दिए माल की रकम|ਦਿੱਤੇ ਮਾਲ ਦੀ ਰਕਮ
Pending returnable challans (|वापसी वाले बाकी चालान (|ਵਾਪਸੀ ਵਾਲੇ ਬਾਕੀ ਚਲਾਨ (
Party / Purpose|पार्टी / काम|ਪਾਰਟੀ / ਕੰਮ
Item Pending|बाकी आइटम|ਬਾਕੀ ਆਈਟਮ
Expected Return|कब लौटेगा|ਕਦੋਂ ਮੁੜੇਗਾ
Finished goods by serial number|सीरियल नंबर से तैयार माल|ਸੀਰੀਅਲ ਨੰਬਰ ਨਾਲ ਤਿਆਰ ਮਾਲ
Serial|सीरियल|ਸੀਰੀਅਲ
Serial Number|सीरियल नंबर|ਸੀਰੀਅਲ ਨੰਬਰ
Dispatch Date|भेजने की तारीख|ਭੇਜਣ ਦੀ ਤਾਰੀਖ
Dispatched but not yet invoiced (|माल गया पर इनवॉइस नहीं बनी (|ਮਾਲ ਗਿਆ ਪਰ ਇਨਵੌਇਸ ਨਹੀਂ ਬਣੀ (
) — for Accounts|) — हिसाब के लिए|) — ਹਿਸਾਬ ਲਈ
Dispatch Note|डिस्पैच नोट|ਡਿਸਪੈਚ ਨੋਟ
Dispatch note|डिस्पैच नोट|ਡਿਸਪੈਚ ਨੋਟ
Dispatch notes|डिस्पैच नोट|ਡਿਸਪੈਚ ਨੋਟ
Customer / Order|ग्राहक / ऑर्डर|ਗਾਹਕ / ਆਰਡਰ
Items / Serials|आइटम / सीरियल|ਆਈਟਮ / ਸੀਰੀਅਲ
Transport|गाड़ी|ਗੱਡੀ
GRN received, supplier bill not received (|माल आया, सप्लायर का बिल नहीं आया (|ਮਾਲ ਆਇਆ, ਸਪਲਾਇਰ ਦਾ ਬਿੱਲ ਨਹੀਂ ਆਇਆ (
PO / Supplier|PO / सप्लायर|PO / ਸਪਲਾਇਰ
Accepted Items|लिया हुआ माल|ਲਿਆ ਹੋਇਆ ਮਾਲ
Job-Wise Material Consumption (per job / machine)|हर जॉब में लगा माल|ਹਰ ਜੌਬ ਵਿੱਚ ਲੱਗਾ ਮਾਲ
Pending Debit Notes (Accounts)|बाकी डेबिट नोट (हिसाब)|ਬਾਕੀ ਡੈਬਿਟ ਨੋਟ (ਹਿਸਾਬ)
Pending Machining Bills (Job Work)|जॉब वर्क के बाकी बिल|ਜੌਬ ਵਰਕ ਦੇ ਬਾਕੀ ਬਿੱਲ
Material Issue|जॉब को माल देना|ਜੌਬ ਨੂੰ ਮਾਲ ਦੇਣਾ
Consumable Issue|खपत का सामान देना|ਖਪਤ ਦਾ ਸਾਮਾਨ ਦੇਣਾ
Return to Store|स्टोर में वापसी|ਸਟੋਰ ਵਿੱਚ ਵਾਪਸੀ
Scrap / Wastage|स्क्रैप / खराब माल|ਸਕ੍ਰੈਪ / ਖਰਾਬ ਮਾਲ
slip|पर्ची|ਪਰਚੀ
Slip|पर्ची|ਪਰਚੀ
Company / Firm (defaults to job company)|कंपनी / फर्म (जॉब वाली खुद आती है)|ਕੰਪਨੀ / ਫਰਮ (ਜੌਬ ਵਾਲੀ ਆਪ ਆਉਂਦੀ ਹੈ)
Company / Firm|कंपनी / फर्म|ਕੰਪਨੀ / ਫਰਮ
Firm|फर्म|ਫਰਮ
Job / Machine Number|जॉब / मशीन नंबर|ਜੌਬ / ਮਸ਼ੀਨ ਨੰਬਰ
Save Material Issue|माल देना सेव करें|ਮਾਲ ਦੇਣਾ ਸੇਵ ਕਰੋ
Save Consumable Issue|सामान देना सेव करें|ਸਾਮਾਨ ਦੇਣਾ ਸੇਵ ਕਰੋ
Save Return to Store|वापसी सेव करें|ਵਾਪਸੀ ਸੇਵ ਕਰੋ
Save Scrap / Wastage|स्क्रैप सेव करें|ਸਕ੍ਰੈਪ ਸੇਵ ਕਰੋ
Recent movements|हाल की पर्चियाँ|ਹਾਲ ਦੀਆਂ ਪਰਚੀਆਂ
Job / Receiver / Reason|जॉब / लेने वाला / वजह|ਜੌਬ / ਲੈਣ ਵਾਲਾ / ਵਜ੍ਹਾ
By|किसने|ਕਿਸ ਨੇ
Receiver Name|लेने वाले का नाम|ਲੈਣ ਵਾਲੇ ਦਾ ਨਾਂ
Finished pieces by grade|ग्रेड के हिसाब से तैयार पीस|ਗ੍ਰੇਡ ਦੇ ਹਿਸਾਬ ਨਾਲ ਤਿਆਰ ਪੀਸ
Pieces|पीस|ਪੀਸ
Piece|पीस|ਪੀਸ
Weight|वज़न|ਵਜ਼ਨ
Value of one|एक की कीमत|ਇੱਕ ਦੀ ਕੀਮਤ
Move bad pieces|खराब पीस अलग करें|ਖਰਾਬ ਪੀਸ ਵੱਖਰੇ ਕਰੋ
Shift|शिफ्ट|ਸ਼ਿਫਟ
Issue kg|दिया (किलो)|ਦਿੱਤਾ (ਕਿਲੋ)
Burning kg|जला (किलो)|ਸੜਿਆ (ਕਿਲੋ)
Heat|हीट|ਹੀਟ
Received kg|आया (किलो)|ਆਇਆ (ਕਿਲੋ)
Yield %|यील्ड %|ਯੀਲਡ %
Rejection %|रिजेक्शन %|ਰਿਜੈਕਸ਼ਨ %
Dispatch pc|भेजे पीस|ਭੇਜੇ ਪੀਸ
New heat number|नया हीट नंबर|ਨਵਾਂ ਹੀਟ ਨੰਬਰ
Raw item|कच्चा माल|ਕੱਚਾ ਮਾਲ
Weight (kg)|वज़न (किलो)|ਵਜ਼ਨ (ਕਿਲੋ)
Mill certificate|मिल सर्टिफिकेट|ਮਿੱਲ ਸਰਟੀਫਿਕੇਟ
Mill certificate number|मिल सर्टिफिकेट नंबर|ਮਿੱਲ ਸਰਟੀਫਿਕੇਟ ਨੰਬਰ
Heat trace / lot recall lookup|हीट नंबर से खोजें|ਹੀਟ ਨੰਬਰ ਨਾਲ ਲੱਭੋ
Save Heat Lot|हीट सेव करें|ਹੀਟ ਸੇਵ ਕਰੋ
Furnace fuel and power|भट्ठी का तेल और बिजली|ਭੱਠੀ ਦਾ ਤੇਲ ਅਤੇ ਬਿਜਲੀ
Fuel type|कौन सा तेल|ਕਿਹੜਾ ਤੇਲ
Fuel (litre)|तेल (लीटर)|ਤੇਲ (ਲੀਟਰ)
Fuel rate ₹/litre|तेल का रेट ₹/लीटर|ਤੇਲ ਦਾ ਰੇਟ ₹/ਲੀਟਰ
Batch number|बैच नंबर|ਬੈਚ ਨੰਬਰ
Production (kg)|उत्पादन (किलो)|ਉਤਪਾਦਨ (ਕਿਲੋ)
Production kg|उत्पादन (किलो)|ਉਤਪਾਦਨ (ਕਿਲੋ)
Meter start|मीटर शुरू में|ਮੀਟਰ ਸ਼ੁਰੂ ਵਿੱਚ
Meter end|मीटर आखिर में|ਮੀਟਰ ਅਖੀਰ ਵਿੱਚ
Power rate ₹/unit|बिजली का रेट ₹/यूनिट|ਬਿਜਲੀ ਦਾ ਰੇਟ ₹/ਯੂਨਿਟ
Record Fuel Entry|तेल की एंट्री सेव करें|ਤੇਲ ਦੀ ਐਂਟਰੀ ਸੇਵ ਕਰੋ
Record Power Entry|बिजली की एंट्री सेव करें|ਬਿਜਲੀ ਦੀ ਐਂਟਰੀ ਸੇਵ ਕਰੋ
Month by month|महीने के हिसाब से|ਮਹੀਨੇ ਦੇ ਹਿਸਾਬ ਨਾਲ
Fuel ₹|तेल ₹|ਤੇਲ ₹
Power ₹|बिजली ₹|ਬਿਜਲੀ ₹
Energy ₹/kg|ऊर्जा ₹/किलो|ਊਰਜਾ ₹/ਕਿਲੋ
Vs Previous Month|पिछले महीने से|ਪਿਛਲੇ ਮਹੀਨੇ ਨਾਲੋਂ
Delivery Challan|डिलीवरी चालान|ਡਿਲੀਵਰੀ ਚਲਾਨ
Kg and pieces of one item|एक आइटम के किलो और पीस|ਇੱਕ ਆਈਟਮ ਦੇ ਕਿਲੋ ਅਤੇ ਪੀਸ
Kg|किलो|ਕਿਲੋ
kg|किलो|ਕਿਲੋ
Theoretical kg|ड्राइंग का वज़न|ਡਰਾਇੰਗ ਦਾ ਵਜ਼ਨ
Rate/kg|रेट/किलो|ਰੇਟ/ਕਿਲੋ
Rate/pc|रेट/पीस|ਰੇਟ/ਪੀਸ
Secondary unit|दूसरी यूनिट|ਦੂਜੀ ਯੂਨਿਟ
Weight per piece (kg)|एक पीस का वज़न (किलो)|ਇੱਕ ਪੀਸ ਦਾ ਵਜ਼ਨ (ਕਿਲੋ)
Theoretical weight (kg)|ड्राइंग का वज़न (किलो)|ਡਰਾਇੰਗ ਦਾ ਵਜ਼ਨ (ਕਿਲੋ)
Set Dual Unit|किलो-पीस सेव करें|ਕਿਲੋ-ਪੀਸ ਸੇਵ ਕਰੋ
Reason|वजह|ਵਜ੍ਹਾ
Rates|रेट|ਰੇਟ
Packing|पैकिंग|ਪੈਕਿੰਗ
Grades|ग्रेड|ਗ੍ਰੇਡ
Grade|ग्रेड|ਗ੍ਰੇਡ
Sale rate by item and grade|आइटम और ग्रेड का बेचने का रेट|ਆਈਟਮ ਅਤੇ ਗ੍ਰੇਡ ਦਾ ਵੇਚਣ ਦਾ ਰੇਟ
Rate for one piece|एक पीस का रेट|ਇੱਕ ਪੀਸ ਦਾ ਰੇਟ
Rate for one piece (₹, before GST)|एक पीस का रेट (₹, GST से पहले)|ਇੱਕ ਪੀਸ ਦਾ ਰੇਟ (₹, GST ਤੋਂ ਪਹਿਲਾਂ)
Save rate|रेट सेव करें|ਰੇਟ ਸੇਵ ਕਰੋ
Owner Control — Factory at a Glance|मालिक नियंत्रण — पूरी फैक्ट्री एक नज़र में|ਮਾਲਕ ਕੰਟਰੋਲ — ਪੂਰੀ ਫੈਕਟਰੀ ਇੱਕ ਨਜ਼ਰ ਵਿੱਚ
Money Stuck Outside|बाहर फँसा पैसा|ਬਾਹਰ ਫਸਿਆ ਪੈਸਾ
Yield / Leakage|यील्ड / रिसाई|ਯੀਲਡ / ਰਿਸਾਈ
Rate Hikes|रेट बढ़े|ਰੇਟ ਵਧੇ
Factory Board|फैक्ट्री बोर्ड|ਫੈਕਟਰੀ ਬੋਰਡ
Idle Money (Dead Stock)|सोया पैसा (डेड स्टॉक)|ਸੁੱਤਾ ਪੈਸਾ (ਡੈੱਡ ਸਟਾਕ)
Stockout Shield|माल खत्म होने से बचाव|ਮਾਲ ਮੁੱਕਣ ਤੋਂ ਬਚਾਅ
OK|ठीक|ਠੀਕ
Money Stuck Outside — Job-Worker Ageing|बाहर फँसा पैसा — किसके पास, कितने दिन से|ਬਾਹਰ ਫਸਿਆ ਪੈਸਾ — ਕਿਸ ਕੋਲ, ਕਿੰਨੇ ਦਿਨ ਤੋਂ
Yield / Leakage Variance Board|यील्ड / रिसाई — हिसाब और असल का फर्क|ਯੀਲਡ / ਰਿਸਾਈ — ਹਿਸਾਬ ਅਤੇ ਅਸਲ ਦਾ ਫ਼ਰਕ
Supplier Rate Hike Alert|सप्लायर ने रेट बढ़ाया|ਸਪਲਾਇਰ ਨੇ ਰੇਟ ਵਧਾਇਆ
Factory Board — Production Surveillance|फैक्ट्री बोर्ड — उत्पादन पर नज़र|ਫੈਕਟਰੀ ਬੋਰਡ — ਉਤਪਾਦਨ 'ਤੇ ਨਜ਼ਰ
Where Jobs Are Held Up|जॉब कहाँ अटके हैं|ਜੌਬ ਕਿੱਥੇ ਅਟਕੇ ਹਨ
Job|जॉब|ਜੌਬ
Stage|कहाँ तक|ਕਿੱਥੇ ਤੱਕ
Machine / Operator|मशीन / ऑपरेटर|ਮਸ਼ੀਨ / ਓਪਰੇਟਰ
Operator|ऑपरेटर|ਓਪਰੇਟਰ
Progress|कितना हुआ|ਕਿੰਨਾ ਹੋਇਆ
Held Up|कब से अटका|ਕਦੋਂ ਤੋਂ ਅਟਕਿਆ
Machine-wise Today: Target vs Actual|आज हर मशीन: टारगेट और असल|ਅੱਜ ਹਰ ਮਸ਼ੀਨ: ਟਾਰਗੇਟ ਅਤੇ ਅਸਲ
Operator Accounts — Last 7 Days (piece rate on QC-passed pieces only)|ऑपरेटर का हिसाब — 7 दिन (सिर्फ अच्छे पीस पर पैसा)|ਓਪਰੇਟਰ ਦਾ ਹਿਸਾਬ — 7 ਦਿਨ (ਸਿਰਫ਼ ਚੰਗੇ ਪੀਸ 'ਤੇ ਪੈਸਾ)
QC-Pass Piece|अच्छे पीस|ਚੰਗੇ ਪੀਸ
QC-Pass|अच्छे पीस|ਚੰਗੇ ਪੀਸ
Reject (unpaid)|रिजेक्ट (पैसा नहीं)|ਰਿਜੈਕਟ (ਪੈਸਾ ਨਹੀਂ)
Earned|कमाया|ਕਮਾਇਆ
Advance Deducted|एडवांस कटा|ਐਡਵਾਂਸ ਕੱਟਿਆ
Net Payable|देना है|ਦੇਣਾ ਹੈ
Machine / Operator Master|मशीन / ऑपरेटर की लिस्ट|ਮਸ਼ੀਨ / ਓਪਰੇਟਰ ਦੀ ਲਿਸਟ
New Machine Name|नई मशीन का नाम|ਨਵੀਂ ਮਸ਼ੀਨ ਦਾ ਨਾਂ
+ Add Machine|+ मशीन जोड़ें|+ ਮਸ਼ੀਨ ਜੋੜੋ
New Operator Name|नए ऑपरेटर का नाम|ਨਵੇਂ ਓਪਰੇਟਰ ਦਾ ਨਾਂ
+ Add Operator|+ ऑपरेटर जोड़ें|+ ਓਪਰੇਟਰ ਜੋੜੋ
Daily Floor Entry — Just 3 Numbers|रोज़ की फ्लोर एंट्री — सिर्फ 3 नंबर|ਰੋਜ਼ ਦੀ ਫਲੋਰ ਐਂਟਰੀ — ਸਿਰਫ਼ 3 ਨੰਬਰ
Job (optional)|जॉब (चाहें तो)|ਜੌਬ (ਚਾਹੋ ਤਾਂ)
Stage (if changed)|कहाँ तक पहुँचा (बदला हो तो)|ਕਿੱਥੇ ਤੱਕ ਪਹੁੰਚਿਆ (ਬਦਲਿਆ ਹੋਵੇ ਤਾਂ)
Target Qty|टारगेट पीस|ਟਾਰਗੇਟ ਪੀਸ
Target|टारगेट|ਟਾਰਗੇਟ
Good Qty (QC-pass)|अच्छे पीस (QC पास)|ਚੰਗੇ ਪੀਸ (QC ਪਾਸ)
Reject Qty|रिजेक्ट पीस|ਰਿਜੈਕਟ ਪੀਸ
Downtime (minutes)|मशीन बंद रही (मिनट)|ਮਸ਼ੀਨ ਬੰਦ ਰਹੀ (ਮਿੰਟ)
Downtime|बंद रही|ਬੰਦ ਰਹੀ
Downtime Reason|बंद रहने की वजह|ਬੰਦ ਰਹਿਣ ਦੀ ਵਜ੍ਹਾ
Piece Rate (₹/QC-pass piece)|पीस रेट (₹/अच्छा पीस)|ਪੀਸ ਰੇਟ (₹/ਚੰਗਾ ਪੀਸ)
Advance Paid (₹, optional)|एडवांस दिया (₹, चाहें तो)|ਐਡਵਾਂਸ ਦਿੱਤਾ (₹, ਚਾਹੋ ਤਾਂ)
Save Floor Entry|फ्लोर एंट्री सेव करें|ਫਲੋਰ ਐਂਟਰੀ ਸੇਵ ਕਰੋ
Idle Money — Dead Stock|सोया पैसा — डेड स्टॉक|ਸੁੱਤਾ ਪੈਸਾ — ਡੈੱਡ ਸਟਾਕ
idle|पड़ा हुआ|ਪਿਆ ਹੋਇਆ
items|आइटम|ਆਈਟਮ
Item|आइटम|ਆਈਟਮ
Items|आइटम|ਆਈਟਮ
Stockout Shield — Before Production Stops|माल खत्म होने से बचाव — काम रुकने से पहले|ਮਾਲ ਮੁੱਕਣ ਤੋਂ ਬਚਾਅ — ਕੰਮ ਰੁਕਣ ਤੋਂ ਪਹਿਲਾਂ
Last Movement|आखिरी बार कब हिला|ਆਖਰੀ ਵਾਰ ਕਦੋਂ ਹਿੱਲਿਆ
Idle For|कितने दिन से पड़ा है|ਕਿੰਨੇ ਦਿਨ ਤੋਂ ਪਿਆ ਹੈ
Stock Remaining|बचा स्टॉक|ਬਚਿਆ ਸਟਾਕ
Days of Stock|कितने दिन चलेगा|ਕਿੰਨੇ ਦਿਨ ਚੱਲੇਗਾ
In Transit / Pending|रास्ते में / बाकी|ਰਸਤੇ ਵਿੱਚ / ਬਾਕੀ
only|सिर्फ|ਸਿਰਫ਼
Create Auto PR|खुद माँग (PR) बनाएँ|ਆਪ ਮੰਗ (PR) ਬਣਾਓ
PO Message to Supplier|सप्लायर को PO संदेश|ਸਪਲਾਇਰ ਨੂੰ PO ਸੁਨੇਹਾ
Challan / Party|चालान / पार्टी|ਚਲਾਨ / ਪਾਰਟੀ
Material Pending|बाकी माल|ਬਾਕੀ ਮਾਲ
Days Outside|कितने दिन से बाहर|ਕਿੰਨੇ ਦਿਨ ਤੋਂ ਬਾਹਰ
WhatsApp Reminder|WhatsApp से याद दिलाएँ|WhatsApp ਨਾਲ ਯਾਦ ਕਰਾਓ
Item / Supplier|आइटम / सप्लायर|ਆਈਟਮ / ਸਪਲਾਇਰ
Previous Rate|पुराना रेट|ਪੁਰਾਣਾ ਰੇਟ
New Rate|नया रेट|ਨਵਾਂ ਰੇਟ
Increase|कितना बढ़ा|ਕਿੰਨਾ ਵਧਿਆ
Annual Impact (est.)|साल भर का असर (अंदाज़ा)|ਸਾਲ ਭਰ ਦਾ ਅਸਰ (ਅੰਦਾਜ਼ਾ)
Physical Stock Count|स्टॉक की गिनती|ਸਟਾਕ ਦੀ ਗਿਣਤੀ
Search item / code / bin / store|आइटम / कोड / बिन / स्टोर खोजें|ਆਈਟਮ / ਕੋਡ / ਬਿਨ / ਸਟੋਰ ਲੱਭੋ
Counted by|किसने गिना|ਕਿਸ ਨੇ ਗਿਣਿਆ
Print count sheet|गिनती की शीट छापें|ਗਿਣਤੀ ਦੀ ਸ਼ੀਟ ਛਾਪੋ
System Qty|सॉफ्टवेयर में|ਸਾਫਟਵੇਅਰ ਵਿੱਚ
Physical Qty (write / enter)|गिनकर मिला (लिखें)|ਗਿਣ ਕੇ ਮਿਲਿਆ (ਲਿਖੋ)
Reason (if different)|वजह (फर्क हो तो)|ਵਜ੍ਹਾ (ਫ਼ਰਕ ਹੋਵੇ ਤਾਂ)
Suppliers, Customers & Jobs|सप्लायर, ग्राहक और जॉब|ਸਪਲਾਇਰ, ਗਾਹਕ ਅਤੇ ਜੌਬ
Suppliers|सप्लायर|ਸਪਲਾਇਰ
Customers|ग्राहक|ਗਾਹਕ
Supplier|सप्लायर|ਸਪਲਾਇਰ
Customer|ग्राहक|ਗਾਹਕ
Jobs / Machines|जॉब / मशीन|ਜੌਬ / ਮਸ਼ੀਨ
Name|नाम|ਨਾਂ
WhatsApp Number (for sending PO)|WhatsApp नंबर (PO भेजने के लिए)|WhatsApp ਨੰਬਰ (PO ਭੇਜਣ ਲਈ)
Purchase — PR → PO → Gate → QC → GRN|खरीद — PR → PO → गेट → QC → GRN|ਖਰੀਦ — PR → PO → ਗੇਟ → QC → GRN
Open Step 4 QC →|कदम 4 QC खोलें →|ਕਦਮ 4 QC ਖੋਲ੍ਹੋ →
1. Purchase Requisition (PR)|1. खरीद की माँग (PR)|1. ਖਰੀਦ ਦੀ ਮੰਗ (PR)
Item / Qty|आइटम / मात्रा|ਆਈਟਮ / ਮਾਤਰਾ
Qty|मात्रा|ਮਾਤਰਾ
PO Created|PO बन गया|PO ਬਣ ਗਿਆ
2. Purchase Order (PO)|2. परचेज़ ऑर्डर (PO)|2. ਪਰਚੇਜ਼ ਆਰਡਰ (PO)
Approved PR|मंज़ूर माँग (PR)|ਮਨਜ਼ੂਰ ਮੰਗ (PR)
Company / Firm (PO will be issued from this company)|कंपनी / फर्म (PO इसी नाम से बनेगा)|ਕੰਪਨੀ / ਫਰਮ (PO ਇਸੇ ਨਾਂ ਨਾਲ ਬਣੇਗਾ)
Expected Delivery|माल कब आएगा|ਮਾਲ ਕਦੋਂ ਆਵੇਗਾ
Direct PO Reason * (Manager only, no PR)|सीधे PO की वजह * (सिर्फ मैनेजर, बिना PR)|ਸਿੱਧੇ PO ਦੀ ਵਜ੍ਹਾ * (ਸਿਰਫ਼ ਮੈਨੇਜਰ, ਬਿਨਾਂ PR)
+ Add item line|+ और आइटम जोड़ें|+ ਹੋਰ ਆਈਟਮ ਜੋੜੋ
+ Item line|+ और आइटम|+ ਹੋਰ ਆਈਟਮ
Release PO|PO जारी करें|PO ਜਾਰੀ ਕਰੋ
Supplier / Lines|सप्लायर / आइटम|ਸਪਲਾਇਰ / ਆਈਟਮ
Gate Entry|गेट एंट्री|ਗੇਟ ਐਂਟਰੀ
Amend / Cancel PO|PO बदलें / रद्द करें|PO ਬਦਲੋ / ਰੱਦ ਕਰੋ
Send to supplier|सप्लायर को भेजें|ਸਪਲਾਇਰ ਨੂੰ ਭੇਜੋ
Closed|बंद|ਬੰਦ
3. Gate Entry (material arrived)|3. गेट एंट्री (माल आया)|3. ਗੇਟ ਐਂਟਰੀ (ਮਾਲ ਆਇਆ)
Gate Entry Type|एंट्री किस तरह की|ਐਂਟਰੀ ਕਿਸ ਤਰ੍ਹਾਂ ਦੀ
Against PO|किस PO का माल|ਕਿਸ PO ਦਾ ਮਾਲ
Supplier Invoice / Challan No.|सप्लायर का बिल / चालान नंबर|ਸਪਲਾਇਰ ਦਾ ਬਿੱਲ / ਚਲਾਨ ਨੰਬਰ
Invoice Date|बिल की तारीख|ਬਿੱਲ ਦੀ ਤਾਰੀਖ
Transporter (optional)|ट्रांसपोर्टर (चाहें तो)|ਟ੍ਰਾਂਸਪੋਰਟਰ (ਚਾਹੋ ਤਾਂ)
Vehicle No. (optional)|गाड़ी नंबर (चाहें तो)|ਗੱਡੀ ਨੰਬਰ (ਚਾਹੋ ਤਾਂ)
Record Gate Entry|गेट एंट्री सेव करें|ਗੇਟ ਐਂਟਰੀ ਸੇਵ ਕਰੋ
Record Gate Entry → Step 4 QC|गेट एंट्री सेव करें → कदम 4 QC|ਗੇਟ ਐਂਟਰੀ ਸੇਵ ਕਰੋ → ਕਦਮ 4 QC
All Gate Entries (|सभी गेट एंट्री (|ਸਾਰੀਆਂ ਗੇਟ ਐਂਟਰੀਆਂ (
QC Pending (|QC बाकी (|QC ਬਾਕੀ (
GRN Done (|GRN हो गई (|GRN ਹੋ ਗਈ (
GRN Done|GRN हो गई|GRN ਹੋ ਗਈ
QC Pending|QC बाकी|QC ਬਾਕੀ
PO / Invoice|PO / बिल|PO / ਬਿੱਲ
Status / Next Step|स्थिति / अगला काम|ਸਥਿਤੀ / ਅਗਲਾ ਕੰਮ
Material Arrived — QC Pending|माल आया — QC बाकी|ਮਾਲ ਆਇਆ — QC ਬਾਕੀ
Step 4: Do QC → Create GRN|कदम 4: QC करें → GRN बनाएँ|ਕਦਮ 4: QC ਕਰੋ → GRN ਬਣਾਓ
Gate photo|गेट की फोटो|ਗੇਟ ਦੀ ਫੋਟੋ
4. Quality Check (QC) → Create GRN|4. क्वालिटी जाँच (QC) → GRN बनाएँ|4. ਕੁਆਲਿਟੀ ਜਾਂਚ (QC) → GRN ਬਣਾਓ
Gate Entry (QC Pending)|गेट एंट्री (QC बाकी)|ਗੇਟ ਐਂਟਰੀ (QC ਬਾਕੀ)
QC Inspector (optional)|जाँच करने वाला (चाहें तो)|ਜਾਂਚ ਕਰਨ ਵਾਲਾ (ਚਾਹੋ ਤਾਂ)
Rejected qty|रिजेक्ट मात्रा|ਰਿਜੈਕਟ ਮਾਤਰਾ
Heat number (from the steel tag)|हीट नंबर (स्टील के टैग से)|ਹੀਟ ਨੰਬਰ (ਸਟੀਲ ਦੇ ਟੈਗ ਤੋਂ)
Rejection Reason / Fault (compulsory if rejected)|रिजेक्ट की वजह (रिजेक्ट हो तो ज़रूरी)|ਰਿਜੈਕਟ ਦੀ ਵਜ੍ਹਾ (ਰਿਜੈਕਟ ਹੋਵੇ ਤਾਂ ਜ਼ਰੂਰੀ)
QC Remarks (optional)|QC की बात (चाहें तो)|QC ਦੀ ਗੱਲ (ਚਾਹੋ ਤਾਂ)
Complete QC & Create GRN|QC पूरा करें और GRN बनाएँ|QC ਪੂਰਾ ਕਰੋ ਅਤੇ GRN ਬਣਾਓ
GRN List — Accepted above, Rejection below|GRN की लिस्ट — ऊपर लिया, नीचे रिजेक्ट|GRN ਦੀ ਲਿਸਟ — ਉੱਪਰ ਲਿਆ, ਹੇਠਾਂ ਰਿਜੈਕਟ
Accepted — Quality Check Passed|लिया — क्वालिटी पास|ਲਿਆ — ਕੁਆਲਿਟੀ ਪਾਸ
QC/GRN photo|QC/GRN की फोटो|QC/GRN ਦੀ ਫੋਟੋ
Production — BOM, Assembly & Receipt|उत्पादन — BOM, असेंबली और तैयार माल|ਉਤਪਾਦਨ — BOM, ਅਸੈਂਬਲੀ ਅਤੇ ਤਿਆਰ ਮਾਲ
1. Bill of Material (BOM)|1. किसमें क्या लगता है (BOM)|1. ਕਿਸ ਵਿੱਚ ਕੀ ਲੱਗਦਾ ਹੈ (BOM)
Semi-finished / Finished Item|कौन सा माल बनता है|ਕਿਹੜਾ ਮਾਲ ਬਣਦਾ ਹੈ
Component 1|पार्ट 1|ਪਾਰਟ 1
Qty per 1 unit|एक पीस में कितना|ਇੱਕ ਪੀਸ ਵਿੱਚ ਕਿੰਨਾ
Type — raw consumed / scrap added / bags consumed|प्रकार — माल लगा / स्क्रैप बना / बैग लगे|ਕਿਸਮ — ਮਾਲ ਲੱਗਾ / ਸਕ੍ਰੈਪ ਬਣਿਆ / ਬੈਗ ਲੱਗੇ
+ Add component|+ पार्ट जोड़ें|+ ਪਾਰਟ ਜੋੜੋ
Save BOM|BOM सेव करें|BOM ਸੇਵ ਕਰੋ
BOM — components per unit|BOM — एक पीस के पार्ट|BOM — ਇੱਕ ਪੀਸ ਦੇ ਪਾਰਟ
2. Assembly Job (batch)|2. असेंबली जॉब (बैच)|2. ਅਸੈਂਬਲੀ ਜੌਬ (ਬੈਚ)
Item to make|क्या बनाना है|ਕੀ ਬਣਾਉਣਾ ਹੈ
Batch Quantity|बैच की मात्रा|ਬੈਚ ਦੀ ਮਾਤਰਾ
Create Assembly Job|असेंबली जॉब बनाएँ|ਅਸੈਂਬਲੀ ਜੌਬ ਬਣਾਓ
Assembly Job|असेंबली जॉब|ਅਸੈਂਬਲੀ ਜੌਬ
Produced|बना|ਬਣਿਆ
3. Production Receipt (fitting done)|3. तैयार माल लेना (फिटिंग हो गई)|3. ਤਿਆਰ ਮਾਲ ਲੈਣਾ (ਫਿਟਿੰਗ ਹੋ ਗਈ)
Receipt|रसीद|ਰਸੀਦ
Components Used|लगे हुए पार्ट|ਲੱਗੇ ਹੋਏ ਪਾਰਟ
Forging|फोर्जिंग|ਫੋਰਜਿੰਗ
Work|काम|ਕੰਮ
Scrap sale|स्क्रैप बेचना|ਸਕ੍ਰੈਪ ਵੇਚਣਾ
Tool room|टूल रूम|ਟੂਲ ਰੂਮ
Jobs now|अभी के जॉब|ਹੁਣ ਦੇ ਜੌਬ
Open job cards|जॉब कार्ड खोलें|ਜੌਬ ਕਾਰਡ ਖੋਲ੍ਹੋ
Stopped in quality|क्वालिटी में रुके|ਕੁਆਲਿਟੀ ਵਿੱਚ ਰੁਕੇ
Pieces in rework|रीवर्क में पीस|ਰੀਵਰਕ ਵਿੱਚ ਪੀਸ
Other forging work|फोर्जिंग के बाकी काम|ਫੋਰਜਿੰਗ ਦੇ ਬਾਕੀ ਕੰਮ
Make pieces: steel, cutting, forging, quality, packing|पीस बनाना: स्टील, कटिंग, फोर्जिंग, क्वालिटी, पैकिंग|ਪੀਸ ਬਣਾਉਣਾ: ਸਟੀਲ, ਕਟਿੰਗ, ਫੋਰਜਿੰਗ, ਕੁਆਲਿਟੀ, ਪੈਕਿੰਗ
What to deliver when, and which machine makes it|कब क्या देना है और कौन सी मशीन बनाएगी|ਕਦੋਂ ਕੀ ਦੇਣਾ ਹੈ ਅਤੇ ਕਿਹੜੀ ਮਸ਼ੀਨ ਬਣਾਏਗੀ
Work out a rate for a customer|ग्राहक के लिए रेट निकालना|ਗਾਹਕ ਲਈ ਰੇਟ ਕੱਢਣਾ
Sell first or second quality pieces|पहली या दूसरी क्वालिटी के पीस बेचना|ਪਹਿਲੀ ਜਾਂ ਦੂਜੀ ਕੁਆਲਿਟੀ ਦੇ ਪੀਸ ਵੇਚਣਾ
Goods came back from a customer|ग्राहक से माल वापस आया|ਗਾਹਕ ਤੋਂ ਮਾਲ ਵਾਪਸ ਆਇਆ
Weighbridge slip|धर्मकाँटे की पर्ची|ਧਰਮ ਕੰਡੇ ਦੀ ਪਰਚੀ
Export packing list|एक्सपोर्ट पैकिंग लिस्ट|ਐਕਸਪੋਰਟ ਪੈਕਿੰਗ ਲਿਸਟ
PPAP documents|PPAP के कागज़|PPAP ਦੇ ਕਾਗਜ਼
Dies, machines and repairs|डाई, मशीन और रिपेयर|ਡਾਈ, ਮਸ਼ੀਨ ਅਤੇ ਰਿਪੇਅਰ
Transport charges|गाड़ी का भाड़ा|ਗੱਡੀ ਦਾ ਭਾੜਾ
Piece-rate wages|पीस रेट की मज़दूरी|ਪੀਸ ਰੇਟ ਦੀ ਮਜ਼ਦੂਰੀ
Piece-rate wages,|पीस रेट की मज़दूरी,|ਪੀਸ ਰੇਟ ਦੀ ਮਜ਼ਦੂਰੀ,
Invoice made for the wrong grade|इनवॉइस गलत ग्रेड की बन गई|ਇਨਵੌਇਸ ਗਲਤ ਗ੍ਰੇਡ ਦੀ ਬਣ ਗਈ
Match purchase bills with GSTR-2B|खरीद के बिल GSTR-2B से मिलाएँ|ਖਰੀਦ ਦੇ ਬਿੱਲ GSTR-2B ਨਾਲ ਮਿਲਾਓ
Pincode|पिनकोड|ਪਿੰਨਕੋਡ
Pincode (for e-way bill)|पिनकोड (ई-वे बिल के लिए)|ਪਿੰਨਕੋਡ (ਈ-ਵੇ ਬਿੱਲ ਲਈ)
State|राज्य|ਰਾਜ
State (customer without GSTIN)|राज्य (GSTIN न हो तो)|ਰਾਜ (GSTIN ਨਾ ਹੋਵੇ ਤਾਂ)
Job Code|जॉब कोड|ਜੌਬ ਕੋਡ
Job / Machine|जॉब / मशीन|ਜੌਬ / ਮਸ਼ੀਨ
Add job / machine|जॉब / मशीन जोड़ें|ਜੌਬ / ਮਸ਼ੀਨ ਜੋੜੋ
Company / Firm (job belongs to this company)|कंपनी / फर्म (जॉब इसी का है)|ਕੰਪਨੀ / ਫਰਮ (ਜੌਬ ਇਸੇ ਦਾ ਹੈ)
Job / Machine Name|जॉब / मशीन का नाम|ਜੌਬ / ਮਸ਼ੀਨ ਦਾ ਨਾਂ
Save Job|जॉब सेव करें|ਜੌਬ ਸੇਵ ਕਰੋ
See by|किस हिसाब से देखें|ਕਿਸ ਹਿਸਾਬ ਨਾਲ ਦੇਖੋ
Jobs started in|किस महीने के जॉब|ਕਿਸ ਮਹੀਨੇ ਦੇ ਜੌਬ
Sent for rework|रीवर्क में भेजे|ਰੀਵਰਕ ਵਿੱਚ ਭੇਜੇ
Saved by rework|रीवर्क से बचे|ਰੀਵਰਕ ਨਾਲ ਬਚੇ
Still in rework|अभी रीवर्क में|ਹਾਲੇ ਰੀਵਰਕ ਵਿੱਚ
Scrapped in quality|क्वालिटी में स्क्रैप|ਕੁਆਲਿਟੀ ਵਿੱਚ ਸਕ੍ਰੈਪ
Rejection|रिजेक्शन|ਰਿਜੈਕਸ਼ਨ
Heat treatment|हीट ट्रीटमेंट|ਹੀਟ ਟ੍ਰੀਟਮੈਂਟ
Heat treatment outside|बाहर हीट ट्रीटमेंट|ਬਾਹਰ ਹੀਟ ਟ੍ਰੀਟਮੈਂਟ
Process|काम|ਕੰਮ
Sent|भेजा|ਭੇਜਿਆ
Returned|लौटा|ਮੁੜਿਆ
Overdue Days|कितने दिन लेट|ਕਿੰਨੇ ਦਿਨ ਲੇਟ
Charges|खर्च|ਖਰਚ
Party|पार्टी|ਪਾਰਟੀ
Party name|पार्टी का नाम|ਪਾਰਟੀ ਦਾ ਨਾਂ
Qty (pc)|मात्रा (पीस)|ਮਾਤਰਾ (ਪੀਸ)
Rate ₹/kg|रेट ₹/किलो|ਰੇਟ ₹/ਕਿਲੋ
Expected return date|कब लौटेगा|ਕਦੋਂ ਮੁੜੇਗਾ
Expected Return Date|कब लौटेगा|ਕਦੋਂ ਮੁੜੇਗਾ
Return challan|वापसी का चालान|ਵਾਪਸੀ ਦਾ ਚਲਾਨ
Returned qty|लौटे पीस|ਮੁੜੇ ਪੀਸ
Returned kg|लौटा वज़न|ਮੁੜਿਆ ਵਜ਼ਨ
Send for Heat Treatment|हीट ट्रीटमेंट पर भेजें|ਹੀਟ ਟ੍ਰੀਟਮੈਂਟ 'ਤੇ ਭੇਜੋ
Record Return|वापसी सेव करें|ਵਾਪਸੀ ਸੇਵ ਕਰੋ
Scrap|स्क्रैप|ਸਕ੍ਰੈਪ
Made in production|काम में बना|ਕੰਮ ਵਿੱਚ ਬਣਿਆ
Sold|बिका|ਵਿਕਿਆ
In stock now|अभी स्टॉक में|ਹੁਣ ਸਟਾਕ ਵਿੱਚ
Buyer|खरीदार|ਖਰੀਦਦਾਰ
Rate per kg|एक किलो का रेट|ਇੱਕ ਕਿਲੋ ਦਾ ਰੇਟ
Rate per kg (₹, before GST)|एक किलो का रेट (₹, GST से पहले)|ਇੱਕ ਕਿਲੋ ਦਾ ਰੇਟ (₹, GST ਤੋਂ ਪਹਿਲਾਂ)
Vehicle number|गाड़ी नंबर|ਗੱਡੀ ਨੰਬਰ
Vehicle|गाड़ी|ਗੱਡੀ
Vehicle No.|गाड़ी नंबर|ਗੱਡੀ ਨੰਬਰ
Distance (km)|दूरी (किमी)|ਦੂਰੀ (ਕਿਮੀ)
Sell scrap and make invoice|स्क्रैप बेचें और इनवॉइस बनाएँ|ਸਕ੍ਰੈਪ ਵੇਚੋ ਅਤੇ ਇਨਵੌਇਸ ਬਣਾਓ
Tool|टूल|ਟੂਲ
Rack|रैक|ਰੈਕ
Issued To|किसने लिया|ਕਿਸ ਨੇ ਲਿਆ
Issued to|किसने लिया|ਕਿਸ ਨੇ ਲਿਆ
Use count|कितनी बार लगा|ਕਿੰਨੀ ਵਾਰ ਲੱਗਾ
Issued|दिया हुआ|ਦਿੱਤਾ ਹੋਇਆ
In Store|स्टोर में|ਸਟੋਰ ਵਿੱਚ
In store|स्टोर में|ਸਟੋਰ ਵਿੱਚ
Tool code|टूल कोड|ਟੂਲ ਕੋਡ
Tool name (if new)|टूल का नाम (नया हो तो)|ਟੂਲ ਦਾ ਨਾਂ (ਨਵਾਂ ਹੋਵੇ ਤਾਂ)
Add Tool|टूल जोड़ें|ਟੂਲ ਜੋੜੋ
Issue Tool|टूल दें|ਟੂਲ ਦਿਓ
Return Tool|टूल वापस लें|ਟੂਲ ਵਾਪਸ ਲਓ
Show|दिखाएँ|ਦਿਖਾਓ
Deliveries|डिलीवरी|ਡਿਲੀਵਰੀਆਂ
Machine plan|मशीन का प्लान|ਮਸ਼ੀਨ ਦਾ ਪਲੈਨ
Steel needed|कितना स्टील चाहिए|ਕਿੰਨਾ ਸਟੀਲ ਚਾਹੀਦਾ ਹੈ
Send on|कब भेजना है|ਕਦੋਂ ਭੇਜਣਾ ਹੈ
Item and customer|आइटम और ग्राहक|ਆਈਟਮ ਅਤੇ ਗਾਹਕ
To send|भेजना है|ਭੇਜਣਾ ਹੈ
No job|जॉब नहीं बना|ਜੌਬ ਨਹੀਂ ਬਣਿਆ
Make a job|जॉब बनाएँ|ਜੌਬ ਬਣਾਓ
Late|लेट|ਲੇਟ
Open job|जॉब खोलें|ਜੌਬ ਖੋਲ੍ਹੋ
Plan it|प्लान करें|ਪਲੈਨ ਕਰੋ
On time|समय पर|ਸਮੇਂ ਸਿਰ
What each machine makes|हर मशीन क्या बनाएगी|ਹਰ ਮਸ਼ੀਨ ਕੀ ਬਣਾਏਗੀ
Not planned yet|अभी प्लान नहीं हुआ|ਹਾਲੇ ਪਲੈਨ ਨਹੀਂ ਹੋਇਆ
Plan|प्लान करें|ਪਲੈਨ ਕਰੋ
Plan all for me|सब खुद प्लान करें|ਸਭ ਆਪ ਪਲੈਨ ਕਰੋ
Weekly day off|हफ्ते की छुट्टी|ਹਫ਼ਤੇ ਦੀ ਛੁੱਟੀ
There is enough steel|स्टील काफी है|ਸਟੀਲ ਕਾਫ਼ੀ ਹੈ
Steel (kg)|स्टील (किलो)|ਸਟੀਲ (ਕਿਲੋ)
Steel|स्टील|ਸਟੀਲ
Jobs need|जॉब को चाहिए|ਜੌਬ ਨੂੰ ਚਾਹੀਦਾ
Other orders need|बाकी ऑर्डर को चाहिए|ਬਾਕੀ ਆਰਡਰਾਂ ਨੂੰ ਚਾਹੀਦਾ
On the way|रास्ते में|ਰਸਤੇ ਵਿੱਚ
Short|कम|ਘੱਟ
Receive|माल लें|ਮਾਲ ਲਓ
Job Cards|जॉब कार्ड|ਜੌਬ ਕਾਰਡ
New job|नया जॉब|ਨਵਾਂ ਜੌਬ
Today|आज|ਅੱਜ
All job cards|सभी जॉब कार्ड|ਸਾਰੇ ਜੌਬ ਕਾਰਡ
Where every job is|कौन सा जॉब कहाँ है|ਕਿਹੜਾ ਜੌਬ ਕਿੱਥੇ ਹੈ
Needs you now|अभी आपकी ज़रूरत है|ਹੁਣੇ ਤੁਹਾਡੀ ਲੋੜ ਹੈ
No job here|यहाँ कोई जॉब नहीं|ਇੱਥੇ ਕੋਈ ਜੌਬ ਨਹੀਂ
Material|माल|ਮਾਲ
Cutting|कटिंग|ਕਟਿੰਗ
Trimming|ट्रिमिंग|ਟ੍ਰਿਮਿੰਗ
Quality|क्वालिटी|ਕੁਆਲਿਟੀ
Now|अभी|ਹੁਣ
Later|बाद में|ਬਾਅਦ ਵਿੱਚ
Done|हो गया|ਹੋ ਗਿਆ
Not needed|ज़रूरत नहीं|ਲੋੜ ਨਹੀਂ
Order|ऑर्डर|ਆਰਡਰ
Die|डाई|ਡਾਈ
Dies|डाई|ਡਾਈਆਂ
Dies & Machines|डाई और मशीनें|ਡਾਈਆਂ ਅਤੇ ਮਸ਼ੀਨਾਂ
All dies|सभी डाई|ਸਾਰੀਆਂ ਡਾਈਆਂ
All machines|सभी मशीनें|ਸਾਰੀਆਂ ਮਸ਼ੀਨਾਂ
Machines|मशीनें|ਮਸ਼ੀਨਾਂ
Add a die|डाई जोड़ें|ਡਾਈ ਜੋੜੋ
Add a machine|मशीन जोड़ें|ਮਸ਼ੀਨ ਜੋੜੋ
Add die|डाई सेव करें|ਡਾਈ ਸੇਵ ਕਰੋ
Die number|डाई नंबर|ਡਾਈ ਨੰਬਰ
Die name|डाई का नाम|ਡਾਈ ਦਾ ਨਾਂ
Item it makes|कौन सा पीस बनाती है|ਕਿਹੜਾ ਪੀਸ ਬਣਾਉਂਦੀ ਹੈ
Life in hits|उम्र (कितने वार)|ਉਮਰ (ਕਿੰਨੇ ਵਾਰ)
Hits already done|हो चुके वार|ਹੋ ਚੁੱਕੇ ਵਾਰ
Hits left|बचे वार|ਬਚੇ ਵਾਰ
Used|लग चुका|ਲੱਗ ਚੁੱਕਾ
Die cost per piece|हर पीस में डाई का खर्च|ਹਰ ਪੀਸ ਵਿੱਚ ਡਾਈ ਦਾ ਖਰਚ
Cost of the die (₹)|डाई की कीमत (₹)|ਡਾਈ ਦੀ ਕੀਮਤ (₹)
Send for repair|मरम्मत पर भेजें|ਮੁਰੰਮਤ 'ਤੇ ਭੇਜੋ
Retire this die|यह डाई बंद करें|ਇਹ ਡਾਈ ਬੰਦ ਕਰੋ
Stopped this month|इस महीने बंद रही|ਇਸ ਮਹੀਨੇ ਬੰਦ ਰਹੀ
Next service|अगली सर्विस|ਅਗਲੀ ਸਰਵਿਸ
Ready|तैयार|ਤਿਆਰ
Plan repair|मरम्मत सोचें|ਮੁਰੰਮਤ ਸੋਚੋ
History|इतिहास|ਇਤਿਹਾਸ
Close|बंद करें|ਬੰਦ ਕਰੋ
Pieces to make|कितने पीस बनाने हैं|ਕਿੰਨੇ ਪੀਸ ਬਣਾਉਣੇ ਹਨ
Due date|कब तक|ਕਦੋਂ ਤੱਕ
Due|कब तक|ਕਦੋਂ ਤੱਕ
Weight of one billet (kg)|एक टुकड़े का वज़न (किलो)|ਇੱਕ ਟੁਕੜੇ ਦਾ ਵਜ਼ਨ (ਕਿਲੋ)
Weight of one finished piece (kg)|एक तैयार पीस का वज़न (किलो)|ਇੱਕ ਤਿਆਰ ਪੀਸ ਦਾ ਵਜ਼ਨ (ਕਿਲੋ)
Hardness, lowest|हार्डनेस, सबसे कम|ਹਾਰਡਨੈੱਸ, ਸਭ ਤੋਂ ਘੱਟ
Hardness, highest|हार्डनेस, सबसे ज़्यादा|ਹਾਰਡਨੈੱਸ, ਸਭ ਤੋਂ ਵੱਧ
Hardness unit|हार्डनेस की यूनिट|ਹਾਰਡਨੈੱਸ ਦੀ ਯੂਨਿਟ
Make job card|जॉब कार्ड बनाएँ|ਜੌਬ ਕਾਰਡ ਬਣਾਓ
Now at|अभी कहाँ|ਹੁਣ ਕਿੱਥੇ
Give steel to this job|इस जॉब को स्टील दें|ਇਸ ਜੌਬ ਨੂੰ ਸਟੀਲ ਦਿਓ
Steel given (kg)|दिया स्टील (किलो)|ਦਿੱਤਾ ਸਟੀਲ (ਕਿਲੋ)
Give steel|स्टील दें|ਸਟੀਲ ਦਿਓ
Cut bars into billets|बार के टुकड़े काटें|ਬਾਰ ਦੇ ਟੁਕੜੇ ਕੱਟੋ
Billets cut (pieces)|कटे टुकड़े (पीस)|ਕੱਟੇ ਟੁਕੜੇ (ਪੀਸ)
End pieces weighed (kg)|बचे सिरे का वज़न (किलो)|ਬਚੇ ਸਿਰਿਆਂ ਦਾ ਵਜ਼ਨ (ਕਿਲੋ)
Good bar returned to store (kg)|स्टोर में लौटा अच्छा बार (किलो)|ਸਟੋਰ ਵਿੱਚ ਮੁੜਿਆ ਚੰਗਾ ਬਾਰ (ਕਿਲੋ)
Save cutting|कटिंग सेव करें|ਕਟਿੰਗ ਸੇਵ ਕਰੋ
Forge the billets|टुकड़े फोर्ज करें|ਟੁਕੜੇ ਫੋਰਜ ਕਰੋ
Good pieces|अच्छे पीस|ਚੰਗੇ ਪੀਸ
Rejected pieces|रिजेक्ट पीस|ਰਿਜੈਕਟ ਪੀਸ
Why rejected|रिजेक्ट की वजह|ਰਿਜੈਕਟ ਦੀ ਵਜ੍ਹਾ
Save forging|फोर्जिंग सेव करें|ਫੋਰਜਿੰਗ ਸੇਵ ਕਰੋ
Trim and weigh the scrap|ट्रिम करें और स्क्रैप तौलें|ਟ੍ਰਿਮ ਕਰੋ ਅਤੇ ਸਕ੍ਰੈਪ ਤੋਲੋ
Scrap weighed: flash and rejected pieces (kg)|स्क्रैप का वज़न: फ्लैश और रिजेक्ट पीस (किलो)|ਸਕ੍ਰੈਪ ਦਾ ਵਜ਼ਨ: ਫਲੈਸ਼ ਅਤੇ ਰਿਜੈਕਟ ਪੀਸ (ਕਿਲੋ)
Save trimming|ट्रिमिंग सेव करें|ਟ੍ਰਿਮਿੰਗ ਸੇਵ ਕਰੋ
Pack the pieces|पीस पैक करें|ਪੀਸ ਪੈਕ ਕਰੋ
Pieces in one box|एक बॉक्स में पीस|ਇੱਕ ਬਾਕਸ ਵਿੱਚ ਪੀਸ
Weight of one empty box (kg)|खाली बॉक्स का वज़न (किलो)|ਖਾਲੀ ਬਾਕਸ ਦਾ ਵਜ਼ਨ (ਕਿਲੋ)
Save packing|पैकिंग सेव करें|ਪੈਕਿੰਗ ਸੇਵ ਕਰੋ
Steel in store, all heats|स्टोर में स्टील, सभी हीट|ਸਟੋਰ ਵਿੱਚ ਸਟੀਲ, ਸਾਰੀਆਂ ਹੀਟਾਂ
Heat left after this job|इस जॉब के बाद हीट में बचेगा|ਇਸ ਜੌਬ ਤੋਂ ਬਾਅਦ ਹੀਟ ਵਿੱਚ ਬਚੇਗਾ
Heat not in the list? Add it|हीट लिस्ट में नहीं है? जोड़ें|ਹੀਟ ਲਿਸਟ ਵਿੱਚ ਨਹੀਂ ਹੈ? ਜੋੜੋ
Add heat|हीट जोड़ें|ਹੀਟ ਜੋੜੋ
Cancel this job|यह जॉब रद्द करें|ਇਹ ਜੌਬ ਰੱਦ ਕਰੋ
Billets given|दिए टुकड़े|ਦਿੱਤੇ ਟੁਕੜੇ
Good + rejected|अच्छे + रिजेक्ट|ਚੰਗੇ + ਰਿਜੈਕਟ
When you save, this happens by itself|सेव करते ही यह खुद होगा|ਸੇਵ ਕਰਦੇ ਹੀ ਇਹ ਆਪ ਹੋਵੇਗਾ
Bill|बिल|ਬਿੱਲ
Bills|बिल|ਬਿੱਲ
For|किसलिए|ਕਿਸ ਲਈ
Before GST|GST से पहले|GST ਤੋਂ ਪਹਿਲਾਂ
Receive from rework|रीवर्क से लें|ਰੀਵਰਕ ਤੋਂ ਲਓ
Keep pieces in stock and finish|पीस स्टॉक में रखें और जॉब पूरा करें|ਪੀਸ ਸਟਾਕ ਵਿੱਚ ਰੱਖੋ ਅਤੇ ਜੌਬ ਪੂਰਾ ਕਰੋ
Where|कहाँ|ਕਿੱਥੇ
kg of steel went|किलो स्टील गया|ਕਿਲੋ ਸਟੀਲ ਗਿਆ
Saw loss|कटाई में गया|ਕਟਾਈ ਵਿੱਚ ਗਿਆ
Second quality|दूसरी क्वालिटी|ਦੂਜੀ ਕੁਆਲਿਟੀ
In rework|रीवर्क में|ਰੀਵਰਕ ਵਿੱਚ
In Rework|रीवर्क में|ਰੀਵਰਕ ਵਿੱਚ
Rejected in quality|क्वालिटी में रिजेक्ट|ਕੁਆਲਿਟੀ ਵਿੱਚ ਰਿਜੈਕਟ
Received|आया|ਆਇਆ
Bad pieces, if any|खराब पीस, अगर हों|ਖਰਾਬ ਪੀਸ, ਜੇ ਹੋਣ
Send for rework|रीवर्क पर भेजें|ਰੀਵਰਕ 'ਤੇ ਭੇਜੋ
Finished Goods — Serial Numbers|तैयार माल — सीरियल नंबर|ਤਿਆਰ ਮਾਲ — ਸੀਰੀਅਲ ਨੰਬਰ
Open rework list →|रीवर्क की लिस्ट खोलें →|ਰੀਵਰਕ ਦੀ ਲਿਸਟ ਖੋਲ੍ਹੋ →
Dispatched|भेजा गया|ਭੇਜਿਆ ਗਿਆ
Open dispatched list →|भेजे माल की लिस्ट खोलें →|ਭੇਜੇ ਮਾਲ ਦੀ ਲਿਸਟ ਖੋਲ੍ਹੋ →
Add machine after final testing|आखिरी टेस्ट के बाद मशीन जोड़ें|ਆਖਰੀ ਟੈਸਟ ਤੋਂ ਬਾਅਦ ਮਸ਼ੀਨ ਜੋੜੋ
Machine / Item|मशीन / आइटम|ਮਸ਼ੀਨ / ਆਈਟਮ
Company / Firm (machine belongs to this company)|कंपनी / फर्म (मशीन इसी की है)|ਕੰਪਨੀ / ਫਰਮ (ਮਸ਼ੀਨ ਇਸੇ ਦੀ ਹੈ)
Test Report No.|टेस्ट रिपोर्ट नंबर|ਟੈਸਟ ਰਿਪੋਰਟ ਨੰਬਰ
Test Date|टेस्ट की तारीख|ਟੈਸਟ ਦੀ ਤਾਰੀਖ
Warranty Start|वारंटी कब से|ਵਾਰੰਟੀ ਕਦੋਂ ਤੋਂ
Final Testing Result|आखिरी टेस्ट का नतीजा|ਆਖਰੀ ਟੈਸਟ ਦਾ ਨਤੀਜਾ
Save Machine|मशीन सेव करें|ਮਸ਼ੀਨ ਸੇਵ ਕਰੋ
Finished goods list — by serial number|तैयार माल की लिस्ट — सीरियल नंबर से|ਤਿਆਰ ਮਾਲ ਦੀ ਲਿਸਟ — ਸੀਰੀਅਲ ਨੰਬਰ ਨਾਲ
Test Report / Date|टेस्ट रिपोर्ट / तारीख|ਟੈਸਟ ਰਿਪੋਰਟ / ਤਾਰੀਖ
New test|नया टेस्ट|ਨਵਾਂ ਟੈਸਟ
Tests|टेस्ट|ਟੈਸਟ
Test|टेस्ट|ਟੈਸਟ
Lot|लॉट|ਲੌਟ
Hardness|हार्डनेस|ਹਾਰਡਨੈੱਸ
Result|नतीजा|ਨਤੀਜਾ
Certificate|सर्टिफिकेट|ਸਰਟੀਫਿਕੇਟ
Test certificate|टेस्ट सर्टिफिकेट|ਟੈਸਟ ਸਰਟੀਫਿਕੇਟ
Pass|पास|ਪਾਸ
Fail|फेल|ਫੇਲ੍ਹ
What is tested|क्या टेस्ट किया|ਕੀ ਟੈਸਟ ਕੀਤਾ
Hardness limit, lowest|हार्डनेस की लिमिट, सबसे कम|ਹਾਰਡਨੈੱਸ ਦੀ ਲਿਮਿਟ, ਸਭ ਤੋਂ ਘੱਟ
Hardness limit, highest|हार्डनेस की लिमिट, सबसे ज़्यादा|ਹਾਰਡਨੈੱਸ ਦੀ ਲਿਮਿਟ, ਸਭ ਤੋਂ ਵੱਧ
Pieces tested|कितने पीस टेस्ट किए|ਕਿੰਨੇ ਪੀਸ ਟੈਸਟ ਕੀਤੇ
Lowest reading|सबसे कम रीडिंग|ਸਭ ਤੋਂ ਘੱਟ ਰੀਡਿੰਗ
Highest reading|सबसे ज़्यादा रीडिंग|ਸਭ ਤੋਂ ਵੱਧ ਰੀਡਿੰਗ
Lowest reading (HRC)|सबसे कम रीडिंग (HRC)|ਸਭ ਤੋਂ ਘੱਟ ਰੀਡਿੰਗ (HRC)
Highest reading (HRC)|सबसे ज़्यादा रीडिंग (HRC)|ਸਭ ਤੋਂ ਵੱਧ ਰੀਡਿੰਗ (HRC)
Crack check|क्रैक की जाँच|ਕਰੈਕ ਦੀ ਜਾਂਚ
How cracks were checked|क्रैक कैसे देखा|ਕਰੈਕ ਕਿਵੇਂ ਦੇਖਿਆ
Size check with drawing|ड्राइंग से साइज़ की जाँच|ਡਰਾਇੰਗ ਨਾਲ ਸਾਈਜ਼ ਦੀ ਜਾਂਚ
Tested by|किसने टेस्ट किया|ਕਿਸ ਨੇ ਟੈਸਟ ਕੀਤਾ
Save result|नतीजा सेव करें|ਨਤੀਜਾ ਸੇਵ ਕਰੋ
Part / item|पार्ट / आइटम|ਪਾਰਟ / ਆਈਟਮ
Document|कागज़|ਕਾਗਜ਼
Save PPAP Doc|PPAP कागज़ सेव करें|PPAP ਕਾਗਜ਼ ਸੇਵ ਕਰੋ
Quotations|कोटेशन|ਕੋਟੇਸ਼ਨ
New quotation|नया कोटेशन|ਨਵੀਂ ਕੋਟੇਸ਼ਨ
Waiting for reply|जवाब का इंतज़ार|ਜਵਾਬ ਦੀ ਉਡੀਕ
Got the order|ऑर्डर मिला|ਆਰਡਰ ਮਿਲਿਆ
Customer refused|ग्राहक ने मना किया|ਗਾਹਕ ਨੇ ਮਨ੍ਹਾ ਕੀਤਾ
Quotation|कोटेशन|ਕੋਟੇਸ਼ਨ
Valid till|कब तक मान्य|ਕਦੋਂ ਤੱਕ ਮੰਨਣਯੋਗ
Steel went up|स्टील महँगा हुआ|ਸਟੀਲ ਮਹਿੰਗਾ ਹੋਇਆ
Customer and part|ग्राहक और पार्ट|ਗਾਹਕ ਅਤੇ ਪਾਰਟ
Part|पार्ट|ਪਾਰਟ
Drawing number|ड्राइंग नंबर|ਡਰਾਇੰਗ ਨੰਬਰ
Quantity (pieces)|मात्रा (पीस)|ਮਾਤਰਾ (ਪੀਸ)
Steel rate (₹ per kg)|स्टील का रेट (₹ प्रति किलो)|ਸਟੀਲ ਦਾ ਰੇਟ (₹ ਪ੍ਰਤੀ ਕਿਲੋ)
Cut weight of one billet (kg)|कटे टुकड़े का वज़न (किलो)|ਕੱਟੇ ਟੁਕੜੇ ਦਾ ਵਜ਼ਨ (ਕਿਲੋ)
Who pays for the die|डाई का पैसा कौन देगा|ਡਾਈ ਦਾ ਪੈਸਾ ਕੌਣ ਦੇਵੇਗਾ
Die cost with repairs (₹)|मरम्मत समेत डाई का खर्च (₹)|ਮੁਰੰਮਤ ਸਮੇਤ ਡਾਈ ਦਾ ਖਰਚ (₹)
Pieces the die will make|डाई कितने पीस बनाएगी|ਡਾਈ ਕਿੰਨੇ ਪੀਸ ਬਣਾਏਗੀ
Losses and working costs|नुकसान और काम के खर्च|ਨੁਕਸਾਨ ਅਤੇ ਕੰਮ ਦੇ ਖਰਚ
End pieces and cuts (%)|बचे सिरे और कटाई (%)|ਬਚੇ ਸਿਰੇ ਅਤੇ ਕਟਾਈ (%)
Burning loss (%)|बर्निंग लॉस (%)|ਬਰਨਿੰਗ ਲੌਸ (%)
Scrap sells for (₹ per kg)|स्क्रैप का रेट (₹ प्रति किलो)|ਸਕ੍ਰੈਪ ਦਾ ਰੇਟ (₹ ਪ੍ਰਤੀ ਕਿਲੋ)
Heat treatment (₹ per kg)|हीट ट्रीटमेंट (₹ प्रति किलो)|ਹੀਟ ਟ੍ਰੀਟਮੈਂਟ (₹ ਪ੍ਰਤੀ ਕਿਲੋ)
Power and fuel (₹ per kg of steel)|बिजली और तेल (₹ प्रति किलो स्टील)|ਬਿਜਲੀ ਅਤੇ ਤੇਲ (₹ ਪ੍ਰਤੀ ਕਿਲੋ ਸਟੀਲ)
Wages (₹ per kg of steel)|मज़दूरी (₹ प्रति किलो स्टील)|ਮਜ਼ਦੂਰੀ (₹ ਪ੍ਰਤੀ ਕਿਲੋ ਸਟੀਲ)
Packing (₹ per piece)|पैकिंग (₹ प्रति पीस)|ਪੈਕਿੰਗ (₹ ਪ੍ਰਤੀ ਪੀਸ)
Transport (₹ per piece)|भाड़ा (₹ प्रति पीस)|ਭਾੜਾ (₹ ਪ੍ਰਤੀ ਪੀਸ)
Machining and other work (₹ per piece)|मशीनिंग और बाकी काम (₹ प्रति पीस)|ਮਸ਼ੀਨਿੰਗ ਅਤੇ ਬਾਕੀ ਕੰਮ (₹ ਪ੍ਰਤੀ ਪੀਸ)
Office, rent and repairs (% on cost)|दफ्तर, किराया और रिपेयर (खर्च पर %)|ਦਫ਼ਤਰ, ਕਿਰਾਇਆ ਅਤੇ ਰਿਪੇਅਰ (ਖਰਚ 'ਤੇ %)
Your rate|आपका रेट|ਤੁਹਾਡਾ ਰੇਟ
Profit to keep out of every ₹100|हर ₹100 में से कितना मुनाफा रखना है|ਹਰ ₹100 ਵਿੱਚੋਂ ਕਿੰਨਾ ਮੁਨਾਫ਼ਾ ਰੱਖਣਾ ਹੈ
Rate to quote (₹ per piece)|बताने वाला रेट (₹ प्रति पीस)|ਦੱਸਣ ਵਾਲਾ ਰੇਟ (₹ ਪ੍ਰਤੀ ਪੀਸ)
Rate valid till|रेट कब तक मान्य|ਰੇਟ ਕਦੋਂ ਤੱਕ ਮੰਨਣਯੋਗ
Delivery|डिलीवरी|ਡਿਲੀਵਰੀ
Payment|पेमेंट|ਪੇਮੈਂਟ
Save quotation|कोटेशन सेव करें|ਕੋਟੇਸ਼ਨ ਸੇਵ ਕਰੋ
Cost of one good piece|एक अच्छे पीस का खर्च|ਇੱਕ ਚੰਗੇ ਪੀਸ ਦਾ ਖਰਚ
Print for customer|ग्राहक के लिए छापें|ਗਾਹਕ ਲਈ ਛਾਪੋ
Profit quoted|सोचा हुआ मुनाफा|ਸੋਚਿਆ ਮੁਨਾਫ਼ਾ
Real profit|असली मुनाफा|ਅਸਲੀ ਮੁਨਾਫ਼ਾ
Why|क्यों|ਕਿਉਂ
Sales Orders — Order Book|सेल्स ऑर्डर — ऑर्डर बुक|ਸੇਲਜ਼ ਆਰਡਰ — ਆਰਡਰ ਬੁੱਕ
Open Orders|खुले ऑर्डर|ਖੁੱਲ੍ਹੇ ਆਰਡਰ
Pending + partial|बाकी + आधे गए|ਬਾਕੀ + ਅੱਧੇ ਗਏ
Pending Order Value|बाकी ऑर्डर की रकम|ਬਾਕੀ ਆਰਡਰ ਦੀ ਰਕਮ
Excluding GST, yet to dispatch|GST के बिना, भेजना बाकी|GST ਤੋਂ ਬਿਨਾਂ, ਭੇਜਣਾ ਬਾਕੀ
Delivery Overdue|डिलीवरी लेट|ਡਿਲੀਵਰੀ ਲੇਟ
Date passed, material pending|तारीख निकली, माल बाकी|ਤਾਰੀਖ ਲੰਘੀ, ਮਾਲ ਬਾਕੀ
Advance Balance|बचा एडवांस|ਬਚਿਆ ਐਡਵਾਂਸ
Yet to be adjusted in invoices|इनवॉइस में काटना बाकी|ਇਨਵੌਇਸ ਵਿੱਚ ਕੱਟਣਾ ਬਾਕੀ
New Sales Order|नया सेल्स ऑर्डर|ਨਵਾਂ ਸੇਲਜ਼ ਆਰਡਰ
Customer Order No.|ग्राहक का ऑर्डर नंबर|ਗਾਹਕ ਦਾ ਆਰਡਰ ਨੰਬਰ
Delivery Date|डिलीवरी की तारीख|ਡਿਲੀਵਰੀ ਦੀ ਤਾਰੀਖ
Advance Received (₹)|मिला एडवांस (₹)|ਮਿਲਿਆ ਐਡਵਾਂਸ (₹)
Rate (₹, excl. GST)|रेट (₹, GST के बिना)|ਰੇਟ (₹, GST ਤੋਂ ਬਿਨਾਂ)
Grade (A/B/C)|ग्रेड (A/B/C)|ਗ੍ਰੇਡ (A/B/C)
Create Sales Order|सेल्स ऑर्डर बनाएँ|ਸੇਲਜ਼ ਆਰਡਰ ਬਣਾਓ
Orders (|ऑर्डर (|ਆਰਡਰ (
Items — dispatched / total|आइटम — भेजे / कुल|ਆਈਟਮ — ਭੇਜੇ / ਕੁੱਲ
Value / Pending|रकम / बाकी|ਰਕਮ / ਬਾਕੀ
Advance|एडवांस|ਐਡਵਾਂਸ
Advance +|एडवांस +|ਐਡਵਾਂਸ +
Delivery dates|डिलीवरी की तारीखें|ਡਿਲੀਵਰੀ ਦੀਆਂ ਤਾਰੀਖਾਂ
Customer-wise pending orders|हर ग्राहक के बाकी ऑर्डर|ਹਰ ਗਾਹਕ ਦੇ ਬਾਕੀ ਆਰਡਰ
Delivery Challans & Job Work|डिलीवरी चालान और जॉब वर्क|ਡਿਲੀਵਰੀ ਚਲਾਨ ਅਤੇ ਜੌਬ ਵਰਕ
1. New Delivery Challan (material going out)|1. नया चालान (माल बाहर जा रहा है)|1. ਨਵਾਂ ਚਲਾਨ (ਮਾਲ ਬਾਹਰ ਜਾ ਰਿਹਾ ਹੈ)
Company / Firm (challan will be issued from this company)|कंपनी / फर्म (चालान इसी नाम से)|ਕੰਪਨੀ / ਫਰਮ (ਚਲਾਨ ਇਸੇ ਨਾਂ ਨਾਲ)
Challan Type|चालान का प्रकार|ਚਲਾਨ ਦੀ ਕਿਸਮ
Purpose|किस काम के लिए|ਕਿਸ ਕੰਮ ਲਈ
Party / Job Worker Name|पार्टी / जॉब वर्कर का नाम|ਪਾਰਟੀ / ਜੌਬ ਵਰਕਰ ਦਾ ਨਾਂ
Party Type|पार्टी का प्रकार|ਪਾਰਟੀ ਦੀ ਕਿਸਮ
Item Going Out|बाहर जाने वाला आइटम|ਬਾਹਰ ਜਾਣ ਵਾਲਾ ਆਈਟਮ
Party WhatsApp Number (for reminders)|पार्टी का WhatsApp नंबर (याद दिलाने के लिए)|ਪਾਰਟੀ ਦਾ WhatsApp ਨੰਬਰ (ਯਾਦ ਕਰਾਉਣ ਲਈ)
Allowed Loss %|मान्य नुकसान %|ਮੰਨਣਯੋਗ ਨੁਕਸਾਨ %
Allowed Loss % (scrap above this = red flag)|मान्य नुकसान % (ज़्यादा स्क्रैप = लाल)|ਮੰਨਣਯੋਗ ਨੁਕਸਾਨ % (ਵੱਧ ਸਕ੍ਰੈਪ = ਲਾਲ)
Item Received Back (if different — machined item)|वापस आने वाला आइटम (अलग हो तो)|ਵਾਪਸ ਆਉਣ ਵਾਲਾ ਆਈਟਮ (ਵੱਖਰਾ ਹੋਵੇ ਤਾਂ)
Create Challan|चालान बनाएँ|ਚਲਾਨ ਬਣਾਓ
2. Material Received Back (against challan, after QC)|2. माल वापस आया (चालान पर, जाँच के बाद)|2. ਮਾਲ ਵਾਪਸ ਆਇਆ (ਚਲਾਨ 'ਤੇ, ਜਾਂਚ ਤੋਂ ਬਾਅਦ)
Returnable Challan|वापसी वाला चालान|ਵਾਪਸੀ ਵਾਲਾ ਚਲਾਨ
Accepted Qty|अच्छी मात्रा|ਚੰਗੀ ਮਾਤਰਾ
Accepted Qty (QC passed)|अच्छी मात्रा (QC पास)|ਚੰਗੀ ਮਾਤਰਾ (QC ਪਾਸ)
Failed Qty|खराब मात्रा|ਖਰਾਬ ਮਾਤਰਾ
Failed Qty (scrap write-off)|खराब मात्रा (स्क्रैप)|ਖਰਾਬ ਮਾਤਰਾ (ਸਕ੍ਰੈਪ)
Note|नोट|ਨੋਟ
Stock lying with job workers / parties|जॉब वर्कर / पार्टी के पास पड़ा माल|ਜੌਬ ਵਰਕਰ / ਪਾਰਟੀ ਕੋਲ ਪਿਆ ਮਾਲ
Qty With Party|पार्टी के पास|ਪਾਰਟੀ ਕੋਲ
3. Purchase Return (faulty after GRN, against original GRN)|3. सप्लायर को वापसी (GRN के बाद खराब निकला)|3. ਸਪਲਾਇਰ ਨੂੰ ਵਾਪਸੀ (GRN ਤੋਂ ਬਾਅਦ ਖਰਾਬ ਨਿਕਲਿਆ)
Original GRN|किस GRN का माल|ਕਿਸ GRN ਦਾ ਮਾਲ
Return Quantity|लौटाने की मात्रा|ਮੋੜਨ ਦੀ ਮਾਤਰਾ
Save Purchase Return|वापसी सेव करें|ਵਾਪਸੀ ਸੇਵ ਕਰੋ
Return|वापसी|ਵਾਪਸੀ
GRN / Supplier|GRN / सप्लायर|GRN / ਸਪਲਾਇਰ
All challans — pending returnable first|सभी चालान — बाकी वाले पहले|ਸਾਰੇ ਚਲਾਨ — ਬਾਕੀ ਵਾਲੇ ਪਹਿਲਾਂ
Item (sent / back / scrap)|आइटम (भेजा / लौटा / स्क्रैप)|ਆਈਟਮ (ਭੇਜਿਆ / ਮੁੜਿਆ / ਸਕ੍ਰੈਪ)
Receive Back|वापस लें|ਵਾਪਸ ਲਓ
Dispatch|डिस्पैच|ਡਿਸਪੈਚ
Sales return|ग्राहक से वापसी|ਗਾਹਕ ਤੋਂ ਵਾਪਸੀ
Weighbridge|धर्मकाँटा|ਧਰਮ ਕੰਡਾ
Freight|भाड़ा|ਭਾੜਾ
Freight,|भाड़ा,|ਭਾੜਾ,
to pay|देना है|ਦੇਣਾ ਹੈ
Export packing|एक्सपोर्ट पैकिंग|ਐਕਸਪੋਰਟ ਪੈਕਿੰਗ
New Dispatch Note|नया डिस्पैच नोट|ਨਵਾਂ ਡਿਸਪੈਚ ਨੋਟ
Dispatch Company / Firm (machine's company by default)|भेजने वाली कंपनी / फर्म|ਭੇਜਣ ਵਾਲੀ ਕੰਪਨੀ / ਫਰਮ
Sales Order (link)|सेल्स ऑर्डर|ਸੇਲਜ਼ ਆਰਡਰ
E-way Distance (km)|ई-वे दूरी (किमी)|ਈ-ਵੇ ਦੂਰੀ (ਕਿਮੀ)
Transporter ID (GSTIN)|ट्रांसपोर्टर ID (GSTIN)|ਟ੍ਰਾਂਸਪੋਰਟਰ ID (GSTIN)
Transporter|ट्रांसपोर्टर|ਟ੍ਰਾਂਸਪੋਰਟਰ
LR Number|LR नंबर|LR ਨੰਬਰ
Machines in finished stock — tick to dispatch|तैयार मशीनें — भेजने के लिए टिक करें|ਤਿਆਰ ਮਸ਼ੀਨਾਂ — ਭੇਜਣ ਲਈ ਟਿੱਕ ਕਰੋ
Or dispatch pieces without a serial number|या बिना सीरियल नंबर के पीस भेजें|ਜਾਂ ਬਿਨਾਂ ਸੀਰੀਅਲ ਨੰਬਰ ਦੇ ਪੀਸ ਭੇਜੋ
Spare Item|आइटम|ਆਈਟਮ
Grade (A/B/C — forging)|ग्रेड (A/B/C — फोर्जिंग)|ਗ੍ਰੇਡ (A/B/C — ਫੋਰਜਿੰਗ)
Create Dispatch Note|डिस्पैच नोट बनाएँ|ਡਿਸਪੈਚ ਨੋਟ ਬਣਾਓ
Create Invoice|इनवॉइस बनाएँ|ਇਨਵੌਇਸ ਬਣਾਓ
E-way Bill|ई-वे बिल|ਈ-ਵੇ ਬਿੱਲ
Invoice|इनवॉइस|ਇਨਵੌਇਸ
Invoiced|इनवॉइस बन गई|ਇਨਵੌਇਸ ਬਣ ਗਈ
Print Invoice|इनवॉइस छापें|ਇਨਵੌਇਸ ਛਾਪੋ
E-way bill required|ई-वे बिल चाहिए|ਈ-ਵੇ ਬਿੱਲ ਚਾਹੀਦਾ ਹੈ
E-way JSON|ई-वे फाइल (JSON)|ਈ-ਵੇ ਫਾਈਲ (JSON)
Vehicle / Distance|गाड़ी / दूरी|ਗੱਡੀ / ਦੂਰੀ
Enter Bill No.|बिल नंबर लिखें|ਬਿੱਲ ਨੰਬਰ ਲਿਖੋ
Dispatch photo|डिस्पैच की फोटो|ਡਿਸਪੈਚ ਦੀ ਫੋਟੋ
Invoice and item|इनवॉइस और आइटम|ਇਨਵੌਇਸ ਅਤੇ ਆਈਟਮ
How many came back|कितने वापस आए|ਕਿੰਨੇ ਵਾਪਸ ਆਏ
Why it came back|वापस क्यों आए|ਵਾਪਸ ਕਿਉਂ ਆਏ
Save return|वापसी सेव करें|ਵਾਪਸੀ ਸੇਵ ਕਰੋ
Returned goods|लौटा हुआ माल|ਮੁੜਿਆ ਹੋਇਆ ਮਾਲ
Goods|माल|ਮਾਲ
After checking|जाँच के बाद|ਜਾਂਚ ਤੋਂ ਬਾਅਦ
Gross kg|भरी गाड़ी (किलो)|ਭਰੀ ਗੱਡੀ (ਕਿਲੋ)
Tare kg|खाली गाड़ी (किलो)|ਖਾਲੀ ਗੱਡੀ (ਕਿਲੋ)
Bill weight kg|बिल का वज़न (किलो)|ਬਿੱਲ ਦਾ ਵਜ਼ਨ (ਕਿਲੋ)
Save Slip|पर्ची सेव करें|ਪਰਚੀ ਸੇਵ ਕਰੋ
Net kg|माल का वज़न (किलो)|ਮਾਲ ਦਾ ਵਜ਼ਨ (ਕਿਲੋ)
Bill kg|बिल का वज़न|ਬਿੱਲ ਦਾ ਵਜ਼ਨ
Weight kg|वज़न (किलो)|ਵਜ਼ਨ (ਕਿਲੋ)
Freight ₹|भाड़ा ₹|ਭਾੜਾ ₹
TDS %|TDS %|TDS %
Record Freight|भाड़ा सेव करें|ਭਾੜਾ ਸੇਵ ਕਰੋ
Piece/box|एक बॉक्स में पीस|ਇੱਕ ਬਾਕਸ ਵਿੱਚ ਪੀਸ
Box/pallet|एक पैलेट पर बॉक्स|ਇੱਕ ਪੈਲੇਟ 'ਤੇ ਬਾਕਸ
Box tare kg|खाली बॉक्स (किलो)|ਖਾਲੀ ਬਾਕਸ (ਕਿਲੋ)
Pallet tare kg|खाली पैलेट (किलो)|ਖਾਲੀ ਪੈਲੇਟ (ਕਿਲੋ)
Create Packing List|पैकिंग लिस्ट बनाएँ|ਪੈਕਿੰਗ ਲਿਸਟ ਬਣਾਓ
Packing list|पैकिंग लिस्ट|ਪੈਕਿੰਗ ਲਿਸਟ
Box|बॉक्स|ਬਾਕਸ
Pallet|पैलेट|ਪੈਲੇਟ
Net|नेट|ਨੈੱਟ
Gross|ग्रॉस|ਗ੍ਰੌਸ
Add staff user|स्टाफ का लॉगिन बनाएँ|ਸਟਾਫ ਦਾ ਲੌਗਿਨ ਬਣਾਓ
Password (min 8 characters) — this will be the staff password|पासवर्ड (कम से कम 8 अक्षर) — यही स्टाफ का पासवर्ड होगा|ਪਾਸਵਰਡ (ਘੱਟੋ-ਘੱਟ 8 ਅੱਖਰ) — ਇਹੀ ਸਟਾਫ ਦਾ ਪਾਸਵਰਡ ਹੋਵੇਗਾ
Create user|लॉगिन बनाएँ|ਲੌਗਿਨ ਬਣਾਓ
All users|सभी लॉगिन|ਸਾਰੇ ਲੌਗਿਨ
Actions|काम|ਕੰਮ
Reset password|पासवर्ड बदलें|ਪਾਸਵਰਡ ਬਦਲੋ
Reset devices|डिवाइस हटाएँ|ਡਿਵਾਈਸ ਹਟਾਓ
Device Lock — staff can log in only from an approved PC/phone|डिवाइस लॉक — स्टाफ सिर्फ मंज़ूर कंप्यूटर/फोन से खोल सकता है|ਡਿਵਾਈਸ ਲੌਕ — ਸਟਾਫ ਸਿਰਫ਼ ਮਨਜ਼ੂਰ ਕੰਪਿਊਟਰ/ਫ਼ੋਨ ਤੋਂ ਖੋਲ੍ਹ ਸਕਦਾ ਹੈ
All devices|सभी डिवाइस|ਸਾਰੇ ਡਿਵਾਈਸ
Staff|स्टाफ|ਸਟਾਫ
Device|डिवाइस|ਡਿਵਾਈਸ
First login|पहली बार|ਪਹਿਲੀ ਵਾਰ
Last login|आखिरी बार|ਆਖਰੀ ਵਾਰ
Revoke|बंद करें|ਬੰਦ ਕਰੋ
Whole month|पूरा महीना|ਪੂਰਾ ਮਹੀਨਾ
By item|आइटम के हिसाब से|ਆਈਟਮ ਦੇ ਹਿਸਾਬ ਨਾਲ
By customer|ग्राहक के हिसाब से|ਗਾਹਕ ਦੇ ਹਿਸਾਬ ਨਾਲ
By job|जॉब के हिसाब से|ਜੌਬ ਦੇ ਹਿਸਾਬ ਨਾਲ
Where the money went|पैसा कहाँ गया|ਪੈਸਾ ਕਿੱਥੇ ਗਿਆ
Out of ₹100 sale|₹100 की बिक्री में से|₹100 ਦੀ ਵਿਕਰੀ ਵਿੱਚੋਂ
Month before|पिछला महीना|ਪਿਛਲਾ ਮਹੀਨਾ
Sale|बिक्री|ਵਿਕਰੀ
Cost|खर्च|ਖਰਚ
Profit|मुनाफा|ਮੁਨਾਫ਼ਾ
on sales of|, बिक्री|, ਵਿਕਰੀ
Accounts — Full Accounting|हिसाब — पूरा अकाउंट|ਹਿਸਾਬ — ਪੂਰਾ ਅਕਾਊਂਟ
Overview|एक नज़र|ਇੱਕ ਨਜ਼ਰ
Vouchers|वाउचर|ਵਾਊਚਰ
New Voucher|नया वाउचर|ਨਵਾਂ ਵਾਊਚਰ
Ledger|लेजर|ਲੇਜਰ
Outstanding|लेना-देना|ਲੈਣਾ-ਦੇਣਾ
Wages|मज़दूरी|ਮਜ਼ਦੂਰੀ
Bill correction|बिल सुधारना|ਬਿੱਲ ਸੁਧਾਰਨਾ
Chart of Accounts|खातों की लिस्ट|ਖਾਤਿਆਂ ਦੀ ਲਿਸਟ
Bank Rec|बैंक मिलान|ਬੈਂਕ ਮਿਲਾਨ
Assets & Recurring|मशीनें और मासिक खर्च|ਮਸ਼ੀਨਾਂ ਅਤੇ ਮਾਸਿਕ ਖਰਚ
Month-End Checklist (autonomous)|महीने के आखिर की लिस्ट (खुद बनती है)|ਮਹੀਨੇ ਦੇ ਅਖੀਰ ਦੀ ਲਿਸਟ (ਆਪ ਬਣਦੀ ਹੈ)
Check|जाँच|ਜਾਂਚ
Enter a bill|बिल चढ़ाएँ|ਬਿੱਲ ਚੜ੍ਹਾਓ
Bills entered|चढ़े हुए बिल|ਚੜ੍ਹੇ ਹੋਏ ਬਿੱਲ
Import Master Data — Bring Data from Excel|Excel से डेटा लाएँ|Excel ਤੋਂ ਡਾਟਾ ਲਿਆਓ
Step 1 — Download the template|कदम 1 — खाली फाइल लें|ਕਦਮ 1 — ਖਾਲੀ ਫਾਈਲ ਲਓ
Download Master Data Template (.xlsx)|खाली Excel फाइल लें (.xlsx)|ਖਾਲੀ Excel ਫਾਈਲ ਲਓ (.xlsx)
Step 2 — Upload the completed file|कदम 2 — भरी हुई फाइल डालें|ਕਦਮ 2 — ਭਰੀ ਹੋਈ ਫਾਈਲ ਪਾਓ
Excel / CSV file|Excel / CSV फाइल|Excel / CSV ਫਾਈਲ
File type (choose for CSV)|फाइल में क्या है (CSV के लिए)|ਫਾਈਲ ਵਿੱਚ ਕੀ ਹੈ (CSV ਲਈ)
1. Preview import|1. पहले देखें|1. ਪਹਿਲਾਂ ਦੇਖੋ
2. Confirm import (save)|2. पक्का करें (सेव)|2. ਪੱਕਾ ਕਰੋ (ਸੇਵ)
Backup, Restore & Audit Log|बैकअप, वापस लाना और रिकॉर्ड|ਬੈਕਅੱਪ, ਵਾਪਸ ਲਿਆਉਣਾ ਅਤੇ ਰਿਕਾਰਡ
System status|सिस्टम की हालत|ਸਿਸਟਮ ਦੀ ਹਾਲਤ
Backup|बैकअप|ਬੈਕਅੱਪ
Download backup|बैकअप की फाइल लें|ਬੈਕਅੱਪ ਦੀ ਫਾਈਲ ਲਓ
Backup now (server snapshot)|अभी बैकअप लें (सर्वर पर)|ਹੁਣੇ ਬੈਕਅੱਪ ਲਓ (ਸਰਵਰ 'ਤੇ)
Automatic daily backups (last 14)|रोज़ का बैकअप (पिछले 14)|ਰੋਜ਼ ਦਾ ਬੈਕਅੱਪ (ਪਿਛਲੇ 14)
Restore from backup|बैकअप से वापस लाएँ|ਬੈਕਅੱਪ ਤੋਂ ਵਾਪਸ ਲਿਆਓ
Clean start — clear demo data (customer handover)|नई शुरुआत — डेमो डेटा साफ करें|ਨਵੀਂ ਸ਼ੁਰੂਆਤ — ਡੈਮੋ ਡਾਟਾ ਸਾਫ਼ ਕਰੋ
Type START FRESH to confirm|पक्का करने के लिए START FRESH लिखें|ਪੱਕਾ ਕਰਨ ਲਈ START FRESH ਲਿਖੋ
Clear all data & start fresh|सारा डेटा साफ करके नई शुरुआत करें|ਸਾਰਾ ਡਾਟਾ ਸਾਫ਼ ਕਰਕੇ ਨਵੀਂ ਸ਼ੁਰੂਆਤ ਕਰੋ
Audit log (latest|किसने क्या किया (पिछले|ਕਿਸ ਨੇ ਕੀ ਕੀਤਾ (ਪਿਛਲੇ
Company Settings — 3 Companies|कंपनी सेटिंग — 3 कंपनियाँ|ਕੰਪਨੀ ਸੈਟਿੰਗ — 3 ਕੰਪਨੀਆਂ
Company|कंपनी|ਕੰਪਨੀ
Default|पहली पसंद|ਪਹਿਲੀ ਪਸੰਦ
Company Name|कंपनी का नाम|ਕੰਪਨੀ ਦਾ ਨਾਂ
State Name|राज्य का नाम|ਰਾਜ ਦਾ ਨਾਂ
State Code|राज्य का कोड|ਰਾਜ ਦਾ ਕੋਡ
Billing Address (Invoice To)|बिल का पता|ਬਿੱਲ ਦਾ ਪਤਾ
Delivery Address (Consignee / Ship To)|माल पहुँचाने का पता|ਮਾਲ ਪਹੁੰਚਾਉਣ ਦਾ ਪਤਾ
Bank Details|बैंक की जानकारी|ਬੈਂਕ ਦੀ ਜਾਣਕਾਰੀ
Terms (printed on documents)|शर्तें (कागज़ पर छपेंगी)|ਸ਼ਰਤਾਂ (ਕਾਗਜ਼ 'ਤੇ ਛਪਣਗੀਆਂ)
All|सभी|ਸਾਰੇ
Draft|कच्ची|ਕੱਚੀ
Posted|पक्की|ਪੱਕੀ
Reversed|उलटी हुई|ਉਲਟਾਈ ਹੋਈ
Journal|जर्नल|ਜਰਨਲ
Contra|कॉन्ट्रा|ਕੌਂਟਰਾ
Sales Invoice|बिक्री का बिल|ਵਿਕਰੀ ਦਾ ਬਿੱਲ
Purchase Invoice|खरीद का बिल|ਖਰੀਦ ਦਾ ਬਿੱਲ
Debit Note|डेबिट नोट|ਡੈਬਿਟ ਨੋਟ
Credit Note|क्रेडिट नोट|ਕ੍ਰੈਡਿਟ ਨੋਟ
Approve all|सब मंज़ूर करें|ਸਭ ਮਨਜ਼ੂਰ ਕਰੋ
Number|नंबर|ਨੰਬਰ
Party / Narration|पार्टी / विवरण|ਪਾਰਟੀ / ਵੇਰਵਾ
Voucher Print|वाउचर छापें|ਵਾਊਚਰ ਛਾਪੋ
Approve / Post|मंज़ूर करें|ਮਨਜ਼ੂਰ ਕਰੋ
Delete draft|कच्ची एंट्री हटाएँ|ਕੱਚੀ ਐਂਟਰੀ ਹਟਾਓ
Cheque Print|चेक छापें|ਚੈੱਕ ਛਾਪੋ
Cheque detail|चेक की जानकारी|ਚੈੱਕ ਦੀ ਜਾਣਕਾਰੀ
Reverse|उलटी एंट्री|ਉਲਟੀ ਐਂਟਰੀ
Voucher type|वाउचर का प्रकार|ਵਾਊਚਰ ਦੀ ਕਿਸਮ
Party (supplier/customer/job-worker)|पार्टी (सप्लायर/ग्राहक/जॉब वर्कर)|ਪਾਰਟੀ (ਸਪਲਾਇਰ/ਗਾਹਕ/ਜੌਬ ਵਰਕਰ)
Narration|विवरण|ਵੇਰਵਾ
Amount ₹|रकम ₹|ਰਕਮ ₹
Amount|रकम|ਰਕਮ
TDS rate % (0 = none)|TDS रेट % (0 = नहीं)|TDS ਰੇਟ % (0 = ਨਹੀਂ)
Cash / Bank|नकद / बैंक|ਨਕਦ / ਬੈਂਕ
Expense/Income account (if no party)|खर्च/आमदनी का खाता (पार्टी न हो तो)|ਖਰਚ/ਆਮਦਨ ਦਾ ਖਾਤਾ (ਪਾਰਟੀ ਨਾ ਹੋਵੇ ਤਾਂ)
Post|पक्की एंट्री करें|ਪੱਕੀ ਐਂਟਰੀ ਕਰੋ
Save draft|कच्ची सेव करें|ਕੱਚੀ ਸੇਵ ਕਰੋ
Ledger — account-wise, running balance|लेजर — एक खाते का चलता बाकी|ਲੇਜਰ — ਇੱਕ ਖਾਤੇ ਦਾ ਚੱਲਦਾ ਬਾਕੀ
Account|खाता|ਖਾਤਾ
From|कब से|ਕਦੋਂ ਤੋਂ
To|कब तक|ਕਦੋਂ ਤੱਕ
Excel export|Excel में निकालें|Excel ਵਿੱਚ ਕੱਢੋ
Trial Balance|ट्रायल बैलेंस|ਟ੍ਰਾਇਲ ਬੈਲੇਂਸ
Tallied|टैली|ਟੈਲੀ
Profit & Loss|मुनाफा और घाटा (P&L)|ਮੁਨਾਫ਼ਾ ਅਤੇ ਘਾਟਾ (P&L)
Income|आमदनी|ਆਮਦਨ
Expense|खर्च|ਖਰਚ
Balance Sheet|बैलेंस शीट|ਬੈਲੇਂਸ ਸ਼ੀਟ
Assets|संपत्ति|ਸੰਪਤੀ
Liabilities|देनदारी|ਦੇਣਦਾਰੀ
Capital|पूँजी|ਪੂੰਜੀ
GST Summary & Cash Flow|GST और कैश फ्लो|GST ਅਤੇ ਕੈਸ਼ ਫਲੋ
Day Book (|डे बुक (|ਡੇ ਬੁੱਕ (
vouchers)|वाउचर)|ਵਾਊਚਰ)
Payable — owed to suppliers (ageing)|देना है — सप्लायर को (कितने दिन पुराना)|ਦੇਣਾ ਹੈ — ਸਪਲਾਇਰ ਨੂੰ (ਕਿੰਨੇ ਦਿਨ ਪੁਰਾਣਾ)
Receivable — due from customers (ageing)|लेना है — ग्राहकों से (कितने दिन पुराना)|ਲੈਣਾ ਹੈ — ਗਾਹਕਾਂ ਤੋਂ (ਕਿੰਨੇ ਦਿਨ ਪੁਰਾਣਾ)
Good pc|अच्छे पीस|ਚੰਗੇ ਪੀਸ
Days|दिन|ਦਿਨ
Create Monthly Wages Draft|महीने की मज़दूरी की कच्ची एंट्री बनाएँ|ਮਹੀਨੇ ਦੀ ਮਜ਼ਦੂਰੀ ਦੀ ਕੱਚੀ ਐਂਟਰੀ ਬਣਾਓ
Grade that really went|असल में कौन सा ग्रेड गया|ਅਸਲ ਵਿੱਚ ਕਿਹੜਾ ਗ੍ਰੇਡ ਗਿਆ
Correct rate (₹, before GST)|सही रेट (₹, GST से पहले)|ਸਹੀ ਰੇਟ (₹, GST ਤੋਂ ਪਹਿਲਾਂ)
Make the correction|सुधार करें|ਸੁਧਾਰ ਕਰੋ
2B file (Excel, CSV or JSON)|2B फाइल (Excel, CSV या JSON)|2B ਫਾਈਲ (Excel, CSV ਜਾਂ JSON)
Matched|मिल गए|ਮਿਲ ਗਏ
Amount is different|रकम अलग है|ਰਕਮ ਵੱਖਰੀ ਹੈ
Only in 2B|सिर्फ 2B में|ਸਿਰਫ਼ 2B ਵਿੱਚ
Only in our books|सिर्फ हमारे खाते में|ਸਿਰਫ਼ ਸਾਡੇ ਖਾਤੇ ਵਿੱਚ
Input credit in 2B|2B में GST क्रेडिट|2B ਵਿੱਚ GST ਕ੍ਰੈਡਿਟ
Input credit in our books|हमारे खाते में GST क्रेडिट|ਸਾਡੇ ਖਾਤੇ ਵਿੱਚ GST ਕ੍ਰੈਡਿਟ
2B amount|2B की रकम|2B ਦੀ ਰਕਮ
Our amount|हमारी रकम|ਸਾਡੀ ਰਕਮ
In books, not in 2B|खाते में है, 2B में नहीं|ਖਾਤੇ ਵਿੱਚ ਹੈ, 2B ਵਿੱਚ ਨਹੀਂ
New account name|नए खाते का नाम|ਨਵੇਂ ਖਾਤੇ ਦਾ ਨਾਂ
Group|समूह|ਸਮੂਹ
Sub-group|उप-समूह|ਉਪ-ਸਮੂਹ
Opening balance ₹ (+ debit, − credit)|शुरुआती बाकी ₹ (+ डेबिट, − क्रेडिट)|ਸ਼ੁਰੂਆਤੀ ਬਾਕੀ ₹ (+ ਡੈਬਿਟ, − ਕ੍ਰੈਡਿਟ)
Add account|खाता जोड़ें|ਖਾਤਾ ਜੋੜੋ
Bank Reconciliation|बैंक से मिलान|ਬੈਂਕ ਨਾਲ ਮਿਲਾਨ
Statement CSV|बैंक स्टेटमेंट (CSV)|ਬੈਂਕ ਸਟੇਟਮੈਂਟ (CSV)
Match|मिलाएँ|ਮਿਲਾਓ
Fixed Assets & Depreciation (WDV / SLM auto)|मशीनें और घिसाई (खुद निकलती है)|ਮਸ਼ੀਨਾਂ ਅਤੇ ਘਸਾਈ (ਆਪ ਨਿਕਲਦੀ ਹੈ)
Asset|संपत्ति|ਸੰਪਤੀ
Purchased|कब खरीदी|ਕਦੋਂ ਖਰੀਦੀ
Method|तरीका|ਤਰੀਕਾ
Book Value Today|आज की कीमत|ਅੱਜ ਦੀ ਕੀਮਤ
Next Year Depreciation|अगले साल की घिसाई|ਅਗਲੇ ਸਾਲ ਦੀ ਘਸਾਈ
Asset name|मशीन / संपत्ति का नाम|ਮਸ਼ੀਨ / ਸੰਪਤੀ ਦਾ ਨਾਂ
Cost ₹|कीमत ₹|ਕੀਮਤ ₹
Rate % / year|रेट % / साल|ਰੇਟ % / ਸਾਲ
Add asset|संपत्ति जोड़ें|ਸੰਪਤੀ ਜੋੜੋ
Recurring Vouchers (rent, salary — auto-draft every month)|हर महीने का खर्च (किराया, सैलरी — कच्ची एंट्री खुद)|ਹਰ ਮਹੀਨੇ ਦਾ ਖਰਚ (ਕਿਰਾਇਆ, ਤਨਖਾਹ — ਕੱਚੀ ਐਂਟਰੀ ਆਪ)
Monthly Date|महीने की तारीख|ਮਹੀਨੇ ਦੀ ਤਾਰੀਖ
Name (e.g. Factory Rent)|नाम (जैसे फैक्ट्री का किराया)|ਨਾਂ (ਜਿਵੇਂ ਫੈਕਟਰੀ ਦਾ ਕਿਰਾਇਆ)
Amount ₹ / month|रकम ₹ / महीना|ਰਕਮ ₹ / ਮਹੀਨਾ
Day of month|महीने की कौन सी तारीख|ਮਹੀਨੇ ਦੀ ਕਿਹੜੀ ਤਾਰੀਖ
Add recurring voucher|मासिक खर्च जोड़ें|ਮਾਸਿਕ ਖਰਚ ਜੋੜੋ
Save|सेव करें|ਸੇਵ ਕਰੋ
Print|छापें|ਛਾਪੋ
Help & Training|सहायता और ट्रेनिंग|ਮਦਦ ਅਤੇ ਟ੍ਰੇਨਿੰਗ
Demo|डेमो|ਡੈਮੋ`;

export const LABEL_ENTRIES: Record<string, { hi: string; pa: string; exact: true }> = {};
for (const line of LABELS.trim().split("\n")) {
  const [en, hi, pa] = line.split("|");
  LABEL_ENTRIES[en] = { hi, pa, exact: true };
  LABEL_ENTRIES[`${en} *`] = { hi: `${hi} *`, pa: `${pa} *`, exact: true }; // zaroori khaana
}
