use cstimer_analyzer_web::time::*;

#[test]
fn test_to_readable_string() {
    let pairs: Vec<(Milliseconds, String)> =
        serde_json::from_str(include_str!("time.json")).unwrap_or_default();
    assert_ne!(pairs.len(), 0);
    for (millis, readable) in pairs {
        assert_eq!(millis.to_readable_string(), readable);
        assert_eq!(millis.as_seconds().to_readable_string(), readable);
    }
}
