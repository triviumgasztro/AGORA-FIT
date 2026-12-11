/**
 * The prepaid weekly discount's condition is that the guest pays the whole order online in advance
 * (docs/rendeles-arazas-kedvezmeny-terv.md, 3.1). No payment provider is wired yet, so no order can meet
 * that condition: the discount is not offered, and the server refuses it. Turn this on only together with
 * a payment integration that records the advance payment before the discount is granted.
 */
export const ONLINE_PREPAYMENT_AVAILABLE: boolean = false;

export const PREPAID_UNAVAILABLE =
  "Az előre fizetett heti kedvezmény csak online előrefizetéssel jár. Az online fizetés még nincs bekötve, ezért ez a kedvezmény most nem választható.";
