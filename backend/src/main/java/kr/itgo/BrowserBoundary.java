package kr.itgo;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.Arrays;
import java.util.Set;
import java.util.stream.Collectors;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@Component
class BrowserBoundary extends OncePerRequestFilter {
  private final Set<String> origins;

  BrowserBoundary(
      @Value("${ITGO_WEB_ORIGINS:http://127.0.0.1:3018,http://localhost:3018}") String allowed) {
    origins =
        Arrays.stream(allowed.split(",")).map(String::trim).collect(Collectors.toUnmodifiableSet());
  }

  @Override
  protected void doFilterInternal(
      HttpServletRequest request, HttpServletResponse response, FilterChain chain)
      throws ServletException, IOException {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
    String origin = request.getHeader("Origin");
    if ("POST".equals(request.getMethod())
        && (!"1".equals(request.getHeader("X-ITGO-Request"))
            || origin != null && !origins.contains(origin))) {
      response.sendError(403);
      return;
    }
    chain.doFilter(request, response);
  }
}
