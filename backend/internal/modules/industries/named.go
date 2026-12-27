package industries

// An industry named in another list's words (1.271.0): LinkedIn's industry
// of a company, or JobAdder's. The agency's own label or alias comes first;
// else LinkedIn's usual names, matched to the industries HyPlug starts with
// (wherever the agency moved or renamed them). No AI: words that name none
// of them name none.

import (
	"context"
	"regexp"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

// NamedIn is the catalogue's version and the industry in use these words
// name ("": none), in the caller's transaction.
func (m *Module) NamedIn(ctx context.Context, tx pgx.Tx, words string) (int, string, error) {
	if err := m.service.ensureIn(ctx, tx); err != nil {
		return 0, "", err
	}
	c, err := catalogueIn(ctx, tx)
	if err != nil {
		return 0, "", err
	}
	if i := Named(c.Items, words); i != nil {
		return c.Version, i.Id, nil
	}
	return c.Version, "", nil
}

// Named is the industry in use another list's words name (nil: none).
func Named(items []api.Industry, words string) *api.Industry {
	if i := MatchLabel(items, words); i != nil {
		return i
	}
	all := catalogueMap(items)
	for _, n := range linkedinNames {
		if n.pattern.MatchString(strings.TrimSpace(words)) {
			if i := semantic(items, n.label); i != nil && active(*i, all) {
				return i
			}
		}
	}
	return nil
}

type linkedinName struct {
	label   string // of an industry HyPlug starts with (seed.json)
	pattern *regexp.Regexp
}

// linkedinNames are LinkedIn's own industry names (whole, today's and those
// before 2022), the more particular first.
var linkedinNames = func() []linkedinName {
	var out []linkedinName
	for _, n := range [][2]string{
		{"FSI – Banking", `banking|retail banking|commercial banking|savings institutions|credit unions?|international trade and development banks?`},
		{"FSI - Investment Bank", `investment banking|capital markets|securities and commodity exchanges`},
		{"FSI - Insurance", `insurance|insurance (carriers|agencies and brokerages)|insurance and employee benefit funds|claims adjusting, actuarial services`},
		{"FSI - Asset Management", `investment (management|advice)|funds and trusts|pension funds|trusts and estates`},
		{"FSI - Private Equity/Venture Capital", `venture capital( and| &) private equity( principals)?`},
		{"Financial Services", `financial services`},
		{"Tech - Sys Integrator/Svc Provider", `it services and it consulting|information technology( and| &) services|it system (design|custom software development|installation and disposal|operations and maintenance|training and support) ?(services)?|information services`},
		{"Tech – Software/Software House", `software development|computer software|(desktop|embedded|mobile|business intelligence)[a-z ]*software products?`},
		{"Tech - Cloud/SaaS", `data infrastructure and analytics|blockchain services|internet publishing|technology, information and internet|data security software products and hosting`},
		{"Tech - Security", `computer( and| &) network security|it system data services security`},
		{"Tech - Networks", `computer networking( products)?`},
		{"Tech - Hardware", `computer hardware( manufacturing)?|computers and electronics manufacturing`},
		{"Tech - Gaming", `computer games|mobile gaming apps`},
		{"Tech – Telecommunications", `telecommunications( carriers)?|wireless services|satellite telecommunications`},
		{"Tech - Call Centre/BPO", `outsourcing/offshoring|outsourcing and offshoring consulting|telephone call centers|business process outsourcing`},
		{"Information Technology & Services", `technology, information and media`},
		{"E-Commerce – Marketplace/Digital Platform", `online and mail order retail|internet marketplace platforms|internet`},
		{"Digital – EduTech", `e-learning( providers)?`},
		{"FMCG – Food & Beverage", `(food and beverage|food|beverage|wine( and| &) spirits|dairy product|bakeries|breweries)( manufacturing| production)?|food( &| and) beverages|food and beverage services|food production`},
		{"FMCG – Fashion & Apparel/Accessories", `(retail )?apparel( &| and) fashion|apparel manufacturing|retail apparel and fashion|footwear manufacturing`},
		{"FMCG – Luxury Goods", `luxury goods( &| and) jewelry|retail luxury goods and jewelry`},
		{"FMCG – Personal Care/Cosmetics", `cosmetics|personal care product manufacturing`},
		{"FMCG – Consumer Electronics", `consumer electronics|household appliance manufacturing`},
		{"FMCG – Sporting Goods", `sporting goods( manufacturing)?`},
		{"FMCG – Retail", `retail|supermarkets|retail groceries|retail (furniture and home furnishings|health and personal care products|office equipment|art supplies|pharmacies)`},
		{"FMCG", `consumer goods|manufacturing of consumer goods|wholesale food and beverage|tobacco( manufacturing)?`},
		{"Industrial/Manufacturing - Semiconductor", `semiconductors?( manufacturing)?|renewable energy semiconductor manufacturing`},
		{"Industrial/Manufacturing - Electronic Components/EMS/CMS", `appliances, electrical, and electronics manufacturing|electrical/electronic manufacturing|electrical equipment manufacturing`},
		{"Industrial/Manufacturing - Automation", `(industrial )?automation( machinery manufacturing)?|robotics engineering|industrial automation`},
		{"Industrial/Manufacturing - Automotive", `automotive|motor vehicle (parts )?manufacturing|retail motor vehicles`},
		{"Industrial/Manufacturing - Aerospace", `aviation( &| and) aerospace( component manufacturing)?|defense and space manufacturing|airlines(/| and )aviation`},
		{"Industrial/Manufacturing - Marine & Shipping", `maritime( transportation)?|shipbuilding`},
		{"Industrial/Manufacturing - Railway & Transportation", `rail transportation|railroad equipment manufacturing|ground passenger transportation|truck transportation|transportation/trucking/railroad`},
		{"Industrial/Manufacturing - Metalwork", `fabricated metal products|primary metal manufacturing|metalworking machinery manufacturing`},
		{"Industrial/Manufacturing - Heavy Industry/Equipment", `machinery( manufacturing)?|industrial machinery manufacturing`},
		{"Distributions & Logistics", `transportation, logistics, supply chain and storage|logistics( and|&| &) supply chain|warehousing( and storage)?|freight and package transportation|package/freight delivery|wholesale( import and export)?|import and export|international trade and development`},
		{"Oil & Gas – Upstream", `oil and gas|oil( &| and) energy|oil extraction|natural gas extraction`},
		{"Energy/Power/Utilities – Mining", `mining|mining( &| and) metals|coal mining|metal ore mining`},
		{"Energy/Power/Utilities - Renewable/Power", `utilities|renewables( &| and) environment|(renewable|solar|wind) (energy|electric)[a-z ]*|electric power (generation|transmission)[a-z, ]*|environmental services|water supply and irrigation systems`},
		{"Agriculture – Crop/Plantation", `farming(, ranching, forestry)?|ranching|horticulture|agriculture`},
		{"Chemicals – Plastic/Package/Print", `plastics( manufacturing)?|packaging( and containers)?( manufacturing)?|plastics and rubber product manufacturing|printing( services)?|paper( and|&| &) forest product( manufactur(ing|e)|s)`},
		{"Chemicals – Textiles", `textile manufacturing|textiles`},
		{"Chemicals – Paint/Coat/Adhesive", `chemicals?( manufacturing)?|paint, coating, and adhesive manufacturing`},
		{"Industrial/Manufacturing", `(industrial )?manufacturing|mechanical or industrial engineering`},
		{"Life Science/Medical - Pharmaceutical", `pharmaceuticals?( manufacturing)?`},
		{"Life Science/Medical - Biotechnology", `biotechnology( research)?`},
		{"Life Science/Medical - Medical devices/Equipment", `medical (devices?|equipment manufacturing)`},
		{"Life Science/Medical - Hospitals/Nursing", `hospitals( and health care)?|hospital( &| and) health care|medical practices?|nursing homes and residential care facilities`},
		{"Life Science/Medical - Labs/CROs", `medical and diagnostic laboratories|research( services)?`},
		{"Life Science/Medical - Veterinary", `veterinary( services)?`},
		{"Life Science/Medical - OTC/Healthcare", `wellness and fitness services|health, wellness( and|&| &) fitness|alternative medicine|mental health care`},
		{"P&C – Architecture", `architecture( and|&| &) planning`},
		{"P&C – Building Materials", `(wholesale )?building materials`},
		{"P&C – Construction", `construction|(residential|nonresidential) building construction|civil engineering|building construction`},
		{"P&C – Interior Design", `interior design`},
		{"P&C – Property Development", `real estate|leasing (non-)?residential real estate`},
		{"P&C – Real Estate Consultancy", `commercial real estate|real estate agents and brokers|facilities services`},
		{"P&C – Hospitality & Tourism", `hospitality|hotels and motels|restaurants|leisure, travel( and|&| &) tourism|travel arrangements|recreational facilities( and services)?`},
		{"Professional Services - Recruitment & Staffing", `staffing( and|&| &) recruiting|human resources( services)?|executive search services`},
		{"Professional Services - Accounting Outsourcing", `accounting`},
		{"Professional Services- Advertising & Marketing", `advertising services|marketing( services|( &| and) advertising)|public relations( and communications)?( services)?|market research|design services|graphic design`},
		{"Professional Services - Consulting", `business consulting and services|management consulting|strategic management services|operations consulting`},
		{"Professional Services", `professional services|law practice|legal services`},
		{"Education", `education(al)?( administration programs| management)?|higher education|primary( and|/) ?secondary education|professional training( and|&| &) coaching`},
		{"Government Sector", `government (administration|relations services)|public (policy( offices)?|safety)|armed forces|military|executive offices`},
	} {
		out = append(out, linkedinName{n[0], regexp.MustCompile(`(?i)^(` + n[1] + `)$`)})
	}
	return out
}()
