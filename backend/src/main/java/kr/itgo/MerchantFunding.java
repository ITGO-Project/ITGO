package kr.itgo;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class MerchantFunding {
  private final JdbcTemplate db;

  MerchantFunding(JdbcTemplate db) {
    this.db = db;
  }

  static void checkTerms(String purpose, long amount) {
    if (purpose == null || purpose.trim().length() < 2 || purpose.length() > 300
        || amount < 10000 || amount > 1000000000L)
      throw new ApiProblem(400, "PLAN_INVALID", "사용 계획과 목표 금액을 확인해 주세요.");
  }

  @Transactional
  public void submit(int shop, UUID id, String purpose, long amount) {
    checkTerms(purpose, amount);
    if (id == null) throw new ApiProblem(400, "REQUEST_INVALID", "신청 정보를 다시 확인해 주세요.");
    String terms = purpose.trim();
    TravelService.lock(db, "merchant-funding:" + shop);
    var existing = db.queryForList("""
        select purpose,amount from merchant_funding where shop=?
        and (id=? or stage not in ('declined','closed')) order by (id=?) desc limit 1
        """, shop, id, id);
    if (!existing.isEmpty()) {
      var row = existing.getFirst();
      if (row.get("purpose").equals(terms) && ((Number) row.get("amount")).longValue()==amount) return;
      throw new ApiProblem(409, "FUNDING_SUBMITTED", "이미 접수된 신청이 있어요. 진행 상황을 확인해 주세요.");
    }
    if (db.update("""
        insert into merchant_funding(id,shop,purpose,amount) values(?,?,?,?)
        on conflict(id) do nothing
        """, id, shop, terms, amount) != 1)
      throw new ApiProblem(409, "REQUEST_CONFLICT", "신청을 다시 열어 주세요.");
  }

  List<Map<String,Object>> latest(int shop) {
    var rows = db.queryForList("""
        select id,purpose,amount,stage,submitted,confirmed_orders,confirmed_gross from merchant_funding where shop=?
        order by submitted desc,id desc limit 1
        """, shop);
    if (!rows.isEmpty()) {
      var app = rows.getFirst();
      app.put("decisions", db.queryForList("""
          select stage,recorded from merchant_funding_decision where application=? order by recorded
          """, app.get("id")));
    }
    return rows;
  }

  List<Map<String,Object>> performance(int shop) {
    // A confirmed block can be ahead of the API clock. A just-issued receipt must
    // already count on the dashboard, including at a Seoul month boundary.
    return db.queryForList("""
        with cutoff as (select greatest(now(),(select created from redemption
                         where shop=? and reason=0 order by created desc limit 1)) as as_of),
        clock as (select as_of,as_of at time zone 'Asia/Seoul' as local_now from cutoff),
        bounds as (select as_of,local_now,date_trunc('month',local_now) as m,
                   date_trunc('quarter',local_now) as q from clock),
        periods as (select *,q-interval '3 months' as previous from bounds),
        quarters as (
            select count(*) filter(where r.created >= (q at time zone 'Asia/Seoul')) as this_quarter,
                   count(*) filter(where r.created < (least(q,previous+(local_now-q)) at time zone 'Asia/Seoul')) as last_quarter
            from periods left join redemption r on r.shop=? and r.reason=0
                and r.created >= (previous at time zone 'Asia/Seoul') and r.created <= as_of
        )
        select to_char(month_start,'YYYY-MM') as month,count(r.order_id) as uses,
               quarters.this_quarter,quarters.last_quarter
        from bounds cross join lateral generate_series(m-interval '5 months',m,interval '1 month') as months(month_start)
        cross join quarters left join redemption r on r.shop=? and r.reason=0
            and r.created >= (month_start at time zone 'Asia/Seoul') and r.created <= as_of
            and r.created < ((month_start+interval '1 month') at time zone 'Asia/Seoul')
        group by month_start,quarters.this_quarter,quarters.last_quarter order by month_start
        """, shop, shop, shop);
  }
}
