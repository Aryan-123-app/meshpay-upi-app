FROM eclipse-temurin:17-jdk AS build
WORKDIR /workspace

COPY .mvn/wrapper .mvn/wrapper
COPY mvnw pom.xml ./
COPY src ./src
RUN chmod +x ./mvnw && ./mvnw -B clean package

FROM eclipse-temurin:17-jre
WORKDIR /app
COPY --from=build /workspace/target/upi-offline-mesh-0.0.1-SNAPSHOT.jar app.jar
EXPOSE 8080
ENTRYPOINT ["sh", "-c", "java -Dserver.port=${PORT:-8080} -jar app.jar"]