// Business-name descriptors, not registered names. Entries are matched in
// context by _companyNamePolicy.js and are not standalone blocked keywords.
export const companyNameEndings = {
  legal: `
    limited | private limited | pvt limited | private ltd | pvt ltd | pvtltd | priv limited
    | p limited | p ltd | opc pvt ltd | opc private limited | one person company
    | ltd | pvt | unlimited | unlimited company | limited liability partnership | llp | llc | plc
    | producer company limited | producer limited | nidhi limited | ifsc limited | ifsc private limited
    | inc | incorporated | corporation | corp | corpn | gmbh | sarl | pte ltd | sdn bhd | bv | ag
    | प्राइवेट लिमिटेड | प्रा लि | लिमिटेड | एलएलपी | প্রাইভেট লিমিটেড | પ્રાઈવેટ લિમિટેડ
  `,
  ownership: `
    company | and company | and co | & co | co | group | group of companies
    | and sons | & sons | sons | and brothers | & brothers | brothers | bros | and partners | & partners
    | associates | and associates | & associates | partners | partnership | enterprises | enterprise | ents | ent
    | ventures | venture | holdings | holding | investments | capital | consortium | syndicate | conglomerate
  `,
  technology: `
    solutions | solution | solns | soln | tech | tek | technology | technologies | teknology | teknologies | techno | technos | technocrats | technovations
    | infotech | softtech | softcom | webtech | medtech | edtech | agritech | biotech | fintech | cleantech
    | infosystems | infosolutions | microsystems | microsolutions | software | softwares | software solutions
    | software services | IT solutions | IT services | IT systems | IT consulting | IT consultancy
    | technology services | technology solutions | digital | digital solutions | digital services | digital systems
    | digital technologies | system | systems | systems integration | computing | informatics | information systems
    | communications | telecom | networks | networking | electronics | automation | industrial automation
    | robotics | labs | laboratories | research labs | research and development | innovations | innovation
    | analytics | data solutions | cyber solutions | cybersecurity | cloud solutions | e solutions | e services
  `,
  engineering: `
    engineering | engineers | engg | engg works | engineering works | engineering services | engineering solutions | engineering systems
    | works | workshops | workshop | metalworks | steelworks | iron works | machine works | mechanical works
    | machinery | machines | machine tools | tools | toolings | tooling | precision tools | precision engineering
    | precision components | fabricators | fabrication | fabrication works | foundry | foundries | forgings
    | castings | moulds | molds | dies | die casting | components | spares | spare parts | auto parts
    | industrial equipment | industrial supplies | industrial services | industrial solutions | heavy equipment
    | equipment | equipments | equipment rentals | machinery rentals | plant hire | crane hire | crane services
    | crane rentals | crane rental | equipment rental | earthmovers | earth movers | earthmoving
    | earthmoving equipment | earthmoving machinery | earthmoving services | earthworks | excavations
    | hydraulics | pneumatics | motors | automotives | automotive | automobiles | auto | autos | tractors
    | electromechanical | electricals | electrical works | electrical services | electrics | instrumentation
    | controls | power systems | rubber products | industrial products | manufacturing | manufacturers
    | manufacturers and exporters | industries | industry | industrials | industrial | engineering industries
  `,
  construction: `
    construction | constructions | construction company | construction equipment | construction services
    | civil works | civil contractors | contractors | contracting | general contractors | builders
    | developers | construction and developers | builders and developers | builders & developers
    | infrastructure | infra | infratech | infraprojects | infra projects | infra ventures | infra solutions
    | projects | turnkey projects | engineering and construction | engineering & construction | epc
    | realty | real estate | real estates | properties | estates | housing | township | townships
    | roads | roadways | highways | tollways | rail infrastructure | mining | minerals | quarries
    | aggregates | building materials | cement | concretes | concrete products | ready mix concrete
    | urban development | architects | architecture | consultants | design consultants | design studio | interiors
  `,
  commerce: `
    traders | trader | trading | trading company | trading co | general trading | trade links | tradelinks
    | trade solutions | trade services | distributors | distribution | dealers | dealerships | dealers and distributors
    | agencies | agency | agency services | marketing | sales | sales and service | sales & service
    | suppliers | supplies | stockists | wholesalers | wholesale | retailers | retail | stores | shop | mart | bazaar
    | showroom | emporium | depot | impex | import export | imports | exports | exporters | importers
    | imports and exports | imports & exports | overseas | international | international trading | global
    | logistics | transport | transports | transportation | transport services | freight | freight services
    | cargo | cargo services | packers and movers | packers & movers | couriers | courier services | shipping
    | supply chain | warehousing | warehouse | lines | fleet services | rentals | rental services | leasing | hire services
  `,
  services: `
    services | service | service centre | service center | repair centre | repair center | after sales service
    | consultancy | consulting | consultancies | advisory | advisors | management | management services
    | business services | business solutions | professional services | outsourcing | staffing | manpower
    | recruitment | security services | facility management | facility services | financial services | finance
    | financials | securities | insurance | insurance brokers | wealth management | media | advertising
    | publications | publishers | printing | printworks | studios | productions | hospitality | hotels
    | travel | travels | tours | tours and travels | tours & travels | tourism | caterers | catering | franchises
  `,
  sectors: `
    agro | agri | agro industries | agricultural equipment | agro products | agri products | agrichemicals
    | farm equipment | farms | plantations | seeds | fertilizers | fertilisers | dairy | dairies | foods
    | food products | food processing | beverages | mills | textiles | garments | apparel | yarns | spinning mills
    | polymers | plastics | packaging | packagings | paper products | corrugators | chemicals | petrochemicals
    | lubricants | lubricating oils | oilfield services | oil and gas | oil & gas | gas | petroleum | fuels
    | power | energy | renewables | renewable energy | solar | solar energy | wind energy | water solutions
    | healthcare | health care | diagnostics | hospitals | medicals | medical equipment | pharma | pharmaceuticals
    | life sciences | biosciences | therapeutics | biopharma | wellness | consumer products | appliances
  `,
  organizations: `
    foundation | association | federation | confederation | council | forum | chamber | chambers
    | chamber of commerce | institute | institution | establishment | organisation | organization | society
    | mission | centre | center | chapter | electoral trust | public charitable trust | trust
    | sansthan | sanstha | pratishthan | mandal | cooperative | co operative | cooperative society | co operative society
  `,
  abbreviations: `
    inst | instt | instn | instns | fndn | fdn | assoc | assn | assocs | fedn | confed | cncl | soc
    | org | orgn | estb | estbl | stn | sanst | ctr | cntr | ctre | c of c | coop
    | entprs | entpr | entrp | entps | indus | indstrs | indl | trdg | trd | distbn | distr | distrs
    | mfg | mfr | mfrs | engrs | engg wks | engg svc | engg svcs | mach tools | eqpt | eqpts | equip
    | svcs | svc | servcs | sol | solns | syst | sys | techs | technol | technols | tchnlgs | consults
    | constn | constr | constrn | devs | devlprs | contrs | proj | projs | infra proj | transp | transpt
    | logst | logsts | intl | intl trdg | exps | imps | hldgs | invts | invst | fin svcs | mgmt svcs
    | प्रा लि | इंजी | इंजी वर्क्स | इंस्ट | इंस्टि
  `,
  spellingVariants: `
    insitute | institue | instute | insti | in st | ins t | inst t | inst itute | insti tute
    | solushn | solushns | solushans | solushuns | solusn | solusns | solutns | solutios | solutons
    | sol ushns | solu shns | solu tions | sol utns | sol ns
    | ass n | asso c | asociates | assosiates | fnd n | foundatn | fundation
    | mf g | eng g | engeniring | enginering | tr dg | tradrs | tra ders | inter prises | enterprizes
  `,
  regional: `
    टेक | टेक्नोलॉजी | टेक्नोलॉजीज | सॉल्यूशन | सॉल्यूशंस | सोल्यूशंस | सॉल्यूशन्स | सोल्यूशन्स
    | इंटरप्राइजेज | एंटरप्राइजेज | एंटरप्राइजेस | एंटरप्राइज़ेज | ट्रेडर्स | ट्रेडिंग | एजेंसी | एजेंसियां
    | इंडस्ट्रीज | उद्योग | निर्माण | बिल्डर्स | डेवलपर्स | इन्फ्रा | इंफ्रा | इंफ्राटेक | इंजीनियरिंग
    | मशीनरी | इक्विपमेंट | सर्विसेज | वर्क्स | एंड कंपनी | और कंपनी | फाउंडेशन | प्रतिष्ठान | संस्थान | मंडल
    | টেক | সলিউশন | সলিউশনস | এন্টারপ্রাইজ | ট্রেডার্স | ইন্ডাস্ট্রিজ | ইঞ্জিনিয়ারিং
    | ટેક | સોલ્યુશન્સ | એન્ટરપ્રાઇઝ | ટ્રેડર્સ | ઇન્ડસ્ટ્રીઝ | એન્જિનિયરિંગ
    | ਟੈਕ | ਸਲੂਸ਼ਨਜ਼ | ਐਂਟਰਪ੍ਰਾਈਜ਼ | ਟਰੇਡਰਜ਼ | ਇੰਜੀਨੀਅਰਿੰਗ
    | ଟେକ୍ | ସଲ୍ୟୁସନ୍ସ | ଏଣ୍ଟରପ୍ରାଇଜେସ୍ | ଟ୍ରେଡର୍ସ
    | டெக் | சொல்யூஷன்ஸ் | என்டர்பிரைசஸ் | டிரேடர்ஸ் | இன்ஜினியரிங்
    | టెక్ | సొల్యూషన్స్ | ఎంటర్‌ప్రైజెస్ | ట్రేడర్స్ | ఇంజినీరింగ్
    | ಟೆಕ್ | ಸೊಲ್ಯೂಷನ್ಸ್ | ಎಂಟರ್‌ಪ್ರೈಸಸ್ | ಟ್ರೇಡರ್ಸ್ | ಎಂಜಿನಿಯರಿಂಗ್
    | ടെക് | സൊല്യൂഷൻസ് | എന്റർപ്രൈസസ് | ട്രേഡേഴ്സ് | എൻജിനീയറിംഗ്
    | ٹیک | سلوشنز | انٹرپرائزز | ٹریڈرز | انجینئرنگ
  `,
};

export const companyNamePrefixes = {
  firm: 'messrs | messieurs | मेसर्स | মেসার্স | મેસર્સ | میسرز',
  supporting: `
    shri | sree | shree | sri | shriji | shreeji | jai | jay | om | maa | sai | guru
    | united | global | national | international | india | indian | bharat | hindustan
    | eastern | western | northern | southern | new | the
    | श्री | श्रीजी | जय | ओम | माँ | साई | गुरु | भारत | हिंदुस्तान
    | শ্রী | શ્રી | ਸ੍ਰੀ | ஸ்ரீ | శ్రీ | ಶ್ರೀ | ശ്രീ
  `,
};
