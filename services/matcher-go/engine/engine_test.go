package engine

import "testing"

func TestMatchRejectsInvalidSide(t *testing.T) {
	orders := []Order{
		{OrderID:"buy-1", TraderID:"buyer", CommodityCode:"TOMATO", GradeCode:"GRADE_1", MarketCode:"NAIROBI", Side:"BID", Price:12000, Quantity:1000, Priority:1, ExpiresAt:2_000_000, Version:1},
	}
	if _, err := Match(orders, 1_000_000); err == nil { t.Fatal("invalid side must be rejected by native engine") }
}

func TestMatchReturnsMakerPriceAndVersions(t *testing.T) {
	orders := []Order{
		{OrderID:"buy-1", TraderID:"buyer", CommodityCode:"TOMATO", GradeCode:"GRADE_1", MarketCode:"NAIROBI", Side:"BUY", Price:12000, Quantity:2000, Priority:1, ExpiresAt:2_000_000, Version:7},
		{OrderID:"sell-1", TraderID:"seller", CommodityCode:"TOMATO", GradeCode:"GRADE_1", MarketCode:"NAIROBI", Side:"SELL", Price:10000, Quantity:1000, Priority:2, ExpiresAt:2_000_000, Version:11},
	}
	result, err := Match(orders, 1_000_000)
	if err != nil { t.Fatal(err) }
	if len(result.Fills) != 1 { t.Fatalf("expected one fill, got %d", len(result.Fills)) }
	fill := result.Fills[0]
	if fill.Price != 12000 || fill.Quantity != 1000 || fill.BuyVersion != 7 || fill.SellVersion != 11 {
		t.Fatalf("unexpected fill: %+v", fill)
	}
}

func TestNativeABIVersion(t *testing.T) {
	if version := ABIVersion(); version != 1 { t.Fatalf("expected ABI version 1, got %d", version) }
}

func TestMatchRejectsInvalidNumericFieldsBeforeNativeCall(t *testing.T) {
	base := Order{
		OrderID: "order-1", TraderID: "trader-1", CommodityCode: "TOMATO",
		GradeCode: "GRADE_1", MarketCode: "NAIROBI", Side: "BUY",
		Price: 12000, Quantity: 1000, Priority: 1, ExpiresAt: 2_000_000, Version: 1,
	}
	cases := []struct {
		name string
		mutate func(*Order)
	}{
		{"zero price", func(order *Order) { order.Price = 0 }},
		{"negative price", func(order *Order) { order.Price = -1 }},
		{"zero quantity", func(order *Order) { order.Quantity = 0 }},
		{"negative quantity", func(order *Order) { order.Quantity = -1 }},
		{"zero priority", func(order *Order) { order.Priority = 0 }},
		{"zero expiry", func(order *Order) { order.ExpiresAt = 0 }},
		{"zero version", func(order *Order) { order.Version = 0 }},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			order := base
			testCase.mutate(&order)
			if _, err := Match([]Order{order}, 1_000_000); err == nil {
				t.Fatal("invalid numeric field must be rejected before calling native matcher")
			}
		})
	}
}

func TestMatchRejectsWhitespaceOnlyIdentityBeforeNativeCall(t *testing.T) {
	order := Order{
		OrderID: "   ", TraderID: "trader-1", CommodityCode: "TOMATO",
		GradeCode: "GRADE_1", MarketCode: "NAIROBI", Side: "BUY",
		Price: 12000, Quantity: 1000, Priority: 1, ExpiresAt: 2_000_000, Version: 1,
	}
	if _, err := Match([]Order{order}, 1_000_000); err == nil {
		t.Fatal("whitespace-only identity must be rejected")
	}
}

func TestMatchRejectsInvalidBoundaryValues(t *testing.T) {
	base := Order{
		OrderID: "order-1", TraderID: "trader-1", CommodityCode: "TOMATO",
		GradeCode: "GRADE_1", MarketCode: "NAIROBI", Side: "BUY",
		Price: 12000, Quantity: 1000, Priority: 1, ExpiresAt: 2_000_000, Version: 1,
	}
	cases := []struct {
		name string
		mutate func(*Order)
		now int64
	}{
		{"zero matching time", func(*Order) {}, 0},
		{"lowercase commodity code", func(order *Order) { order.CommodityCode = "tomato" }, 1_000_000},
		{"pipe in market code", func(order *Order) { order.MarketCode = "NAIROBI|MOMBASA" }, 1_000_000},
		{"embedded NUL in identity", func(order *Order) { order.OrderID = "order\x00forged" }, 1_000_000},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			order := base
			testCase.mutate(&order)
			if _, err := Match([]Order{order}, testCase.now); err == nil {
				t.Fatal("invalid boundary value must be rejected")
			}
		})
	}
}
