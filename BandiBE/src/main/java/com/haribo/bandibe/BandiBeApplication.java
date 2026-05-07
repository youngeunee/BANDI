package com.haribo.bandibe;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.ConfigurationPropertiesScan;

@ConfigurationPropertiesScan
@SpringBootApplication
public class BandiBeApplication {

    public static void main(String[] args) {
        SpringApplication.run(BandiBeApplication.class, args);
    }

}
