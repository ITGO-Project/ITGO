package kr.itgo;

import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

final class ApiProblem extends RuntimeException {
  final int status;
  final String code;

  ApiProblem(int status, String code, String message) {
    super(message);
    this.status = status;
    this.code = code;
  }

  static ApiProblem missing() {
    return new ApiProblem(404, "NOT_FOUND", "해당 기록을 찾을 수 없어요.");
  }
}

@RestControllerAdvice
class Problems {
  @ExceptionHandler(ApiProblem.class)
  ResponseEntity<Map<String, String>> handle(ApiProblem e) {
    return ResponseEntity.status(e.status).body(Map.of("code", e.code, "message", e.getMessage()));
  }
}
